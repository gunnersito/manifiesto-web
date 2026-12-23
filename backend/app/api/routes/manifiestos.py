from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import jwt, JWTError
from app.core.config import SECRET_KEY, ALGORITHM, SUPABASE_URL, SUPABASE_KEY
from typing import Optional, List
from fastapi.responses import Response
from io import BytesIO
import hashlib
import logging

import pandas as pd
from fastapi import APIRouter, UploadFile, File, Form, Query
from pydantic import BaseModel
from supabase import create_client, Client

from app.api.routes.auth import COOKIE_TOKEN
from app.core.config import COL_PROVINCIA, UMBRAL_SIMILITUD, COL_MUNICIPIO, COL_DIRECCION, COL_HBL, COL_BULTOS, ESTADOS
from app.services.excel_parser import (
    cargar_excel,
    aplicar_mapeo_columnas,
    limpiar_manifiesto,
    validar_columnas_esenciales,
)
from app.services.paradas_service import (
    marcar_paradas,
    preparar_salida,
    resumen_paradas,
    ordenar_provincias,
    filtrar_hbls
)
from app.services.estados_service import enriquecer_df_con_estados, guardar_estado, guardar_estados_masivo
from app.services.tarifas_service import (
    obtener_tarifas,
    resumen_con_tarifas,
    totales_de_resumen,
)
from app.services.excel_exporter import (
    exportar_provincia_excel,
    exportar_hoja_ruta_excel,
    exportar_todas_provincias_excel,
    exportar_por_municipios_excel
)
from app.core.database import (
    guardar_manifiesto,
    copiar_asignaciones_anteriores,
    municipios_sin_asignar,
    listar_manifiestos,
    obtener_manifiesto,
    obtener_hbls,
    obtener_hbls_de_provincia,
    obtener_hbls_para_exportar,
    hay_hbls_sin_datos_extra,
    guardar_datos_extra,
    obtener_historial,
    eliminar_manifiesto,
    municipios_de_repartidor,
    buscar_manifiesto_por_hash,
    repartidor_de_usuario,
)

logger = logging.getLogger(__name__)

# Inicializamos el cliente de Supabase
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

security = HTTPBearer(auto_error=False)

def _payload_de_peticion(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> dict:
    """Valida el JWT de la cookie httpOnly o, si no hay, del header Bearer."""
    token = credentials.credentials if credentials else request.cookies.get(COOKIE_TOKEN)
    if not token:
        # Se distingue de un token roto: si el navegador no guardó la cookie, el
        # usuario lo ve en el login y se sabe dónde buscar.
        raise HTTPException(
            status_code=401,
            detail="El navegador no envió la cookie de sesión",
        )
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Token inválido o expirado")

def verificar_admin(payload: dict = Depends(_payload_de_peticion)):
    if payload.get("role") != "admin":
        raise HTTPException(status_code=403, detail="No tienes permisos de administrador")
    return payload

def verificar_lector(payload: dict = Depends(_payload_de_peticion)):
    return payload

def verificar_admin_o_guest(payload: dict = Depends(_payload_de_peticion)):
    """
    El "Excel completo" lo bajan el admin y las cuentas de invitado.

    La cuenta de reparto no descarga el manifiesto entero: tiene su propia
    exportación filtrada por sus provincias asignadas.
    """
    if payload.get("role") not in ("admin", "guest"):
        raise HTTPException(
            status_code=403,
            detail="Solo el admin o un invitado pueden descargar esta exportación",
        )
    return payload

def verificar_repartidor(payload: dict = Depends(_payload_de_peticion)):
    """
    Exige rol "repartidor" y devuelve el nombre vinculado a la cuenta.

    El repartidor sale siempre de la base con el usuario del token, nunca de la
    URL ni del cuerpo: así una cuenta solo puede ver lo suyo.
    """
    if payload.get("role") != "repartidor":
        raise HTTPException(status_code=403, detail="No tienes perfil de repartidor")
    nombre = repartidor_de_usuario(payload.get("sub"))
    if not nombre:
        raise HTTPException(
            status_code=403,
            detail="Tu usuario no tiene un repartidor asignado",
        )
    return {**payload, "repartidor": nombre}

def validar_estado(estado: str) -> None:
    """Rechaza un estado que no esté en la lista, si se ha enviado uno."""
    if estado and estado not in ESTADOS:
        raise HTTPException(
            status_code=400,
            detail=f"Estado inválido. Debe ser uno de: {ESTADOS}",
        )

# Todas las rutas de este router exigen un token válido (cualquier rol).
# Las que además requieren rol admin añaden Depends(verificar_admin).
router = APIRouter(
    prefix="/manifiestos",
    tags=["Manifiestos"],
    dependencies=[Depends(verificar_lector)],
)

# ============================================================
# MODELOS
# ============================================================
class EstadoUpdate(BaseModel):
    hbl: str
    estado: str

class EstadosMasivos(BaseModel):
    hbls: List[str]
    estado: str

# ============================================================
# CARGA DEL MANIFIESTO
# ============================================================
# Nombre de cada columna de la tabla `hbls` en el DataFrame que esperan los
# servicios de paradas.
_COLUMNAS_DESDE_BD = {
    "hbl": COL_HBL,
    "provincia": COL_PROVINCIA,
    "municipio": COL_MUNICIPIO,
    "direccion": COL_DIRECCION,
    "remitente": "Nombre y Apellidos del REMITENTE:",
    "destinatario": "Nombre y Apellidos del DESTINATARIO:",
    "telefono": "Teléfono del DESTINATARIO",
    "contenido": "Contenido del paquete (Descripción)",
    "bultos": COL_BULTOS,
    "peso": "Peso (Kg)",
    "parada": "Paradas",
}


def _df_desde_hbls(filas: list[dict]) -> pd.DataFrame:
    """Convierte filas de la tabla `hbls` al DataFrame que esperan los servicios."""
    return pd.DataFrame(filas).rename(columns=_COLUMNAS_DESDE_BD)


def _cargar_manifiesto(
    contenido: bytes,
    hoja: Optional[str],
    umbral: float = UMBRAL_SIMILITUD,
) -> tuple[pd.DataFrame, dict, int]:
    """
    Lee el Excel, mapea y valida las columnas, limpia las filas y marca paradas.

    Devuelve (df, columnas_renombradas, filas_eliminadas). Lanza un 400 con un
    mensaje claro si el archivo no se puede leer o le faltan columnas esenciales.
    """
    try:
        df = cargar_excel(contenido, hoja)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error al leer el archivo: {str(e)}")

    df, renames = aplicar_mapeo_columnas(df)
    faltantes = validar_columnas_esenciales(df)
    if faltantes:
        raise HTTPException(
            status_code=400,
            detail=f"Faltan columnas esenciales: {faltantes}. Revisa que el Excel las incluya.",
        )

    df, filas_eliminadas = limpiar_manifiesto(df)
    return marcar_paradas(df, umbral=umbral), renames, filas_eliminadas

# ============================================================
# ENDPOINTS
# ============================================================
@router.post("/marcar-estados")
async def marcar_estados(data: EstadosMasivos, payload: dict = Depends(verificar_admin)):
    cantidad = guardar_estados_masivo(data.hbls, data.estado, usuario=payload.get("sub"))
    return {"status": "success", "hbls_actualizados": cantidad, "estado": data.estado}

@router.post("/estado")
async def actualizar_estado(data: EstadoUpdate, payload: dict = Depends(verificar_admin)):
    """Cambia el estado de un HBL. Solo el admin: el invitado solo consulta."""
    if data.estado not in ESTADOS:
        raise HTTPException(status_code=400, detail=f"Estado inválido. Debe ser uno de: {ESTADOS}")
    # El usuario sale del token, no del cuerpo de la petición.
    guardar_estado(data.hbl, data.estado, usuario=payload.get("sub"))
    return {"status": "success", "hbl": data.hbl, "estado": data.estado}

@router.post("/estados-masivos")
async def actualizar_estados_masivos(data: EstadosMasivos, payload: dict = Depends(verificar_admin)):
    """Cambia el estado de varios HBLs. Solo el admin, igual que uno solo."""
    if data.estado not in ESTADOS:
        raise HTTPException(status_code=400, detail=f"Estado inválido. Debe ser uno de: {ESTADOS}")
    cantidad = guardar_estados_masivo(data.hbls, data.estado, usuario=payload.get("sub"))
    return {"status": "success", "hbls_actualizados": cantidad, "estado": data.estado}

# ============================================================
# EXPORTACIONES (Leyendo desde Supabase Storage)
# ============================================================

def descargar_archivo_supabase(manifiesto_id: int) -> bytes:
    nombre_archivo_storage = f"manifiesto_{manifiesto_id}.xlsx"
    try:
        res = supabase.storage.from_("manifiestos").download(nombre_archivo_storage)
        return res
    except Exception:
        raise HTTPException(status_code=404, detail="Archivo original no encontrado en Supabase Storage")

def _df_desde_archivo(manifiesto_id: int) -> pd.DataFrame:
    """Lee el Excel original de Storage tal y como lo procesa la carga."""
    contenido = descargar_archivo_supabase(manifiesto_id)
    df = cargar_excel(contenido, None)
    df, _ = aplicar_mapeo_columnas(df)
    df, _ = limpiar_manifiesto(df)
    return df

def _completar_datos_extra(manifiesto_id: int) -> None:
    """
    Guarda en `hbls` las columnas del Excel sin campo propio (M3, carnet,
    categoría...) en los manifiestos cargados antes de este cambio.

    Se hace una sola vez por manifiesto: a partir de ahí la exportación ya no
    necesita descargar el archivo original.
    """
    if not hay_hbls_sin_datos_extra(manifiesto_id):
        return
    guardar_datos_extra(manifiesto_id, _df_desde_archivo(manifiesto_id))

def _df_exportacion(manifiesto_id: int) -> pd.DataFrame:
    """Manifiesto entero listo para exportar, leído de la tabla `hbls`."""
    _completar_datos_extra(manifiesto_id)
    filas = obtener_hbls_para_exportar(manifiesto_id)
    if not filas:
        raise HTTPException(status_code=404, detail="Manifiesto no encontrado")
    df = _df_desde_hbls(filas)
    return marcar_paradas(enriquecer_df_con_estados(df))

@router.post("/exportar-por-id/{manifiesto_id}/{provincia}")
async def exportar_provincia_por_id(
    manifiesto_id: int,
    provincia: str,
    payload: dict = Depends(verificar_admin_o_guest),
):
    df = _df_exportacion(manifiesto_id)

    df_prov = df[df[COL_PROVINCIA] == provincia]
    if len(df_prov) == 0: raise HTTPException(status_code=404, detail="Provincia no encontrada")

    meta = obtener_manifiesto(manifiesto_id)
    nombre_base = meta["nombre_archivo"].replace(".xlsx", "").replace(".xls", "") if meta else str(manifiesto_id)
    excel_bytes = exportar_provincia_excel(
        df_prov,
        obtener_tarifas(),
        con_tarifas=payload.get("role") == "admin",
        manifiesto=nombre_base,
    )
    return Response(content=excel_bytes, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="manifiesto_{provincia}_{nombre_base}.xlsx"'})

@router.post(
    "/exportar-ruta-por-id/{manifiesto_id}/{provincia}",
    dependencies=[Depends(verificar_admin)],
)
async def exportar_ruta_por_id(manifiesto_id: int, provincia: str):
    df = _df_exportacion(manifiesto_id)

    df_prov = df[df[COL_PROVINCIA] == provincia]
    if len(df_prov) == 0: raise HTTPException(status_code=404, detail="Provincia no encontrada")

    meta = obtener_manifiesto(manifiesto_id)
    nombre_base = meta["nombre_archivo"].replace(".xlsx", "").replace(".xls", "") if meta else str(manifiesto_id)
    excel_bytes = exportar_hoja_ruta_excel(
        df_prov, obtener_tarifas(), manifiesto=nombre_base
    )
    return Response(content=excel_bytes, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="ruta_{provincia}_{nombre_base}.xlsx"'})

@router.post(
    "/exportar-municipios-por-id/{manifiesto_id}/{provincia}",
    dependencies=[Depends(verificar_admin)],
)
async def exportar_municipios_por_id(manifiesto_id: int, provincia: str):
    df = _df_exportacion(manifiesto_id)

    df_prov = df[df[COL_PROVINCIA] == provincia]
    if len(df_prov) == 0: raise HTTPException(status_code=404, detail="Provincia no encontrada")

    meta = obtener_manifiesto(manifiesto_id)
    nombre_base = meta["nombre_archivo"].replace(".xlsx", "").replace(".xls", "") if meta else str(manifiesto_id)
    excel_bytes = exportar_por_municipios_excel(
        df_prov, obtener_tarifas(), manifiesto=nombre_base
    )
    return Response(content=excel_bytes, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="manifiesto_{provincia}_municipios_{nombre_base}.xlsx"'})

@router.post("/exportar-todas-por-id/{manifiesto_id}")
async def exportar_todas_por_id(
    manifiesto_id: int,
    payload: dict = Depends(verificar_admin_o_guest),
):
    df = _df_exportacion(manifiesto_id)

    provincias = ordenar_provincias(df[COL_PROVINCIA].dropna().unique().tolist())
    meta = obtener_manifiesto(manifiesto_id)
    nombre_base = meta["nombre_archivo"].replace(".xlsx", "").replace(".xls", "") if meta else str(manifiesto_id)
    excel_bytes = exportar_todas_provincias_excel(
        df,
        provincias,
        obtener_tarifas(),
        con_tarifas=payload.get("role") == "admin",
        manifiesto=nombre_base,
    )
    return Response(content=excel_bytes, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="manifiesto_todas_provincias_{nombre_base}.xlsx"'})

@router.get("/exportar-mis-municipios/{manifiesto_id}")
def exportar_manifiesto_de_mis_municipios(
    manifiesto_id: int, user: dict = Depends(verificar_repartidor)
):
    """
    El manifiesto completo, solo con los municipios asignados al repartidor.

    El repartidor sale del token: una cuenta no puede pedir los municipios de
    otra. El archivo lleva las mismas hojas que el "Excel completo" del admin.
    """
    nombre = user["repartidor"]
    df = _df_exportacion(manifiesto_id)
    suyos = municipios_de_repartidor(manifiesto_id, nombre)
    claves = pd.MultiIndex.from_frame(df[[COL_PROVINCIA, COL_MUNICIPIO]])
    df = df[claves.isin(suyos)]
    if len(df) == 0:
        raise HTTPException(
            status_code=404,
            detail="No tienes municipios asignados en este manifiesto",
        )

    provincias = ordenar_provincias(df[COL_PROVINCIA].dropna().unique().tolist())
    meta = obtener_manifiesto(manifiesto_id)
    nombre_base = meta["nombre_archivo"].replace(".xlsx", "").replace(".xls", "") if meta else str(manifiesto_id)
    excel_bytes = exportar_todas_provincias_excel(
        df,
        provincias,
        obtener_tarifas(),
        con_tarifas=False,
        manifiesto=nombre_base,
    )
    repartidor_archivo = nombre.replace(" ", "_")
    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="manifiesto_{repartidor_archivo}_{nombre_base}.xlsx"'
        },
    )

# ============================================================
# GUARDAR Y LISTAR
# ============================================================
@router.post("/guardar", dependencies=[Depends(verificar_admin)])
async def guardar_endpoint(
    file: UploadFile = File(...),
    hoja: Optional[str] = Form(None),
    umbral: float = Form(UMBRAL_SIMILITUD),
):
    contenido = await file.read()
    hash_archivo = hashlib.md5(contenido).hexdigest()
    existente = buscar_manifiesto_por_hash(hash_archivo)
    if existente:
        return {"status": "already_exists", "manifiesto_id": existente["id"], "mensaje": "Este archivo ya está cargado", "total_filas": existente["total_filas"], "provincias": existente["resumen"]}

    df, _, _ = _cargar_manifiesto(contenido, hoja, umbral)
    df = enriquecer_df_con_estados(df)

    provincias = ordenar_provincias(df[COL_PROVINCIA].dropna().unique().tolist())
    resumen = []
    for prov in provincias:
        df_p = df[df[COL_PROVINCIA] == prov]
        municipios = sorted(df_p[COL_MUNICIPIO].dropna().unique().tolist())
        resumen.append({"provincia": prov, "hbls": len(df_p), "paradas": int(df_p["Paradas"].sum()), "bultos": int(df_p["Bultos (Cant.)"].sum()), "municipios": municipios})

    manifiesto_id = guardar_manifiesto(file.filename, df, resumen, hash_archivo)

    # Guardar en Supabase Storage. Sin el archivo el manifiesto no se puede
    # descargar ni exportar, así que si el almacenamiento falla se deshace el
    # guardado en BD y se responde con un error claro, en vez de dejar filas
    # huérfanas y devolver un 500 genérico.
    nombre_archivo_storage = f"manifiesto_{manifiesto_id}.xlsx"
    try:
        supabase.storage.from_("manifiestos").upload(
            path=nombre_archivo_storage,
            file=contenido,
            file_options={"content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
        )
    except Exception as error:
        logger.exception("No se pudo guardar el manifiesto %s en Storage", manifiesto_id)
        try:
            eliminar_manifiesto(manifiesto_id)
            detalle = "No se pudo guardar el archivo en el almacenamiento. No se ha guardado ningún manifiesto; inténtalo de nuevo."
        except Exception:
            logger.exception("No se pudo deshacer el manifiesto huérfano %s", manifiesto_id)
            detalle = "No se pudo guardar el archivo en el almacenamiento y el manifiesto quedó incompleto. Avisa al administrador."
        raise HTTPException(status_code=503, detail=detalle) from error

    # Cada municipio recibe al repartidor que tenía en el manifiesto anterior.
    # Los municipios nuevos se quedan sin asignar. Un fallo aquí no invalida el
    # manifiesto ya guardado: el admin puede repartir a mano en Rutas.
    try:
        copiadas = copiar_asignaciones_anteriores(manifiesto_id)
        sin_asignar = municipios_sin_asignar(manifiesto_id)
    except Exception:
        logger.exception(
            "No se pudieron copiar las asignaciones al manifiesto %s",
            manifiesto_id,
        )
        copiadas = 0
        sin_asignar = []

    return {
        "status": "success",
        "manifiesto_id": manifiesto_id,
        "total_filas": len(df),
        "provincias": resumen,
        "asignaciones_copiadas": copiadas,
        "municipios_sin_asignar": sin_asignar,
    }

@router.get("/lista")
async def listar_endpoint():
    return {"manifiestos": listar_manifiestos()}

@router.get("/hbls")
async def hbls_registros_globales(
    manifiesto_id: Optional[int] = None,
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(15, ge=1, le=200),
    busqueda: str = "",
    estado: str = "",
    provincia: str = "",
    municipio: str = "",
    direccion: str = "",
):
    validar_estado(estado)
    return obtener_hbls(manifiesto_id, pagina=pagina, por_pagina=por_pagina, busqueda=busqueda, estado=estado, provincia=provincia, municipio=municipio, direccion=direccion)

@router.get("/historial/{hbl}")
async def historial_hbl(
    hbl: str,
    limite: int = 50,
    payload: dict = Depends(verificar_lector),
):
    """Cambios de estado de un HBL, del más reciente al más antiguo.

    Quién hizo cada cambio es dato del admin: el invitado y el reparto ven el
    estado y la fecha, sin el usuario que lo cambió.
    """
    limite = max(1, min(limite, 200))
    historial = obtener_historial(hbl, limite)
    if payload.get("role") != "admin":
        historial = [
            {"estado": cambio["estado"], "fecha_hora": cambio["fecha_hora"]}
            for cambio in historial
        ]
    return {"hbl": hbl, "historial": historial}

@router.get("/{manifiesto_id}/hbls")
async def hbls_endpoint_filtrado(
    manifiesto_id: int,
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(15, ge=1, le=200),
    busqueda: str = "",
    estado: str = "",
    provincia: str = "",
    municipio: str = "",
    direccion: str = "",
):
    validar_estado(estado)
    return obtener_hbls(manifiesto_id, pagina=pagina, por_pagina=por_pagina, busqueda=busqueda, estado=estado, provincia=provincia, municipio=municipio, direccion=direccion)

@router.get("/{manifiesto_id}")
async def obtener_endpoint(manifiesto_id: int):
    manifiesto = obtener_manifiesto(manifiesto_id)
    if not manifiesto: raise HTTPException(status_code=404, detail="Manifiesto no encontrado")
    return manifiesto

@router.delete("/{manifiesto_id}", dependencies=[Depends(verificar_admin)])
async def eliminar_endpoint(manifiesto_id: int):
    # 1. Eliminar de la base de datos (HBLs y metadatos)
    exito = eliminar_manifiesto(manifiesto_id)
    
    if not exito: 
        raise HTTPException(status_code=404, detail="Manifiesto no encontrado")

    # 2. Eliminar el archivo físico de Supabase Storage
    try:
        nombre_archivo_storage = f"manifiesto_{manifiesto_id}.xlsx"
        supabase.storage.from_("manifiestos").remove([nombre_archivo_storage])
    except Exception as e:
        # Si por alguna razón el archivo no estaba en Storage, no bloqueamos la eliminación
        logger.warning("No se pudo borrar el archivo de Supabase: %s", e)

    return {"status": "success", "deleted_id": manifiesto_id}


@router.post(
    "/{manifiesto_id}/copiar-asignaciones",
    dependencies=[Depends(verificar_admin)],
)
async def copiar_asignaciones_endpoint(manifiesto_id: int):
    """Reaplica la copia de asignaciones del manifiesto anterior a uno ya cargado.

    No toca los municipios que ya tienen repartidor. Devuelve cuántos se
    asignaron y cuáles siguen sin asignar.
    """
    if not obtener_manifiesto(manifiesto_id):
        raise HTTPException(status_code=404, detail="Manifiesto no encontrado")
    try:
        copiadas = copiar_asignaciones_anteriores(manifiesto_id)
        sin_asignar = municipios_sin_asignar(manifiesto_id)
    except Exception as error:
        logger.exception(
            "No se pudieron copiar las asignaciones al manifiesto %s",
            manifiesto_id,
        )
        raise HTTPException(
            status_code=500,
            detail="No se pudieron copiar las asignaciones del manifiesto anterior",
        ) from error
    return {
        "asignaciones_copiadas": copiadas,
        "municipios_sin_asignar": sin_asignar,
    }

# ============================================================
# PROVINCIA POR ID
# ============================================================
@router.post("/{manifiesto_id}/provincia/{provincia}")
async def obtener_provincia_por_id(
    manifiesto_id: int,
    provincia: str,
    busqueda: str = Form(""),
    estado: str = Form(""),
    ubicacion: str = Form(""),
    payload: dict = Depends(verificar_lector),
):
    # Se usan las filas que ya guardó la carga del manifiesto: son las mismas que
    # hay en el Excel de Storage, así que el resumen coincide con él sin
    # descargarlo ni volver a parsearlo en cada visita a la provincia.
    filas = obtener_hbls_de_provincia(manifiesto_id, provincia)
    if not filas:
        raise HTTPException(status_code=404, detail="Provincia no encontrada")

    df_prov = enriquecer_df_con_estados(_df_desde_hbls(filas))

    df_filtrado = filtrar_hbls(df_prov, busqueda=busqueda, estado=estado, ubicacion=ubicacion)

    # Los importes salen de las tarifas, que son del admin. El invitado ve las
    # paradas y sus totales, sin precios ni tipo de parada.
    es_admin = payload.get("role") == "admin"

    if len(df_filtrado) > 0:
        df_filtrado = marcar_paradas(df_filtrado)
        resumen = resumen_paradas(df_filtrado)
        total_paradas = int(df_filtrado["Paradas"].sum())
        if es_admin:
            resumen = resumen_con_tarifas(resumen, provincia)
            importes = totales_de_resumen(resumen)
    else:
        resumen = pd.DataFrame(columns=["Parada", "Destinatario", "Dirección", "Municipio", "Cant HBLs", "Bultos", "Peso (Kg)"])
        total_paradas = 0
        importes = {"total_importe": 0, "paradas_entregadas": 0, "importe_entregadas": 0}

    respuesta = {
        "provincia": provincia,
        "total_paradas": total_paradas,
        "total_hbls": len(df_filtrado),
        "total_hbls_sin_filtro": len(df_prov),
        "paradas": resumen.fillna("").to_dict(orient="records"),
    }
    if es_admin:
        respuesta.update(
            {
                "total_importe": importes["total_importe"],
                "paradas_entregadas": importes["paradas_entregadas"],
                "importe_entregadas": importes["importe_entregadas"],
            }
        )
    return respuesta

# ============================================================
# COMPARAR MANIFIESTOS
# ============================================================
@router.post("/comparar-manifiestos", dependencies=[Depends(verificar_admin)])
async def comparar_manifiestos(
        file_general: UploadFile = File(...),
        file_ventas: UploadFile = File(...),
):
    try:
        contenido_general = await file_general.read()
        df_general = cargar_excel(contenido_general, None)
        df_general, _ = aplicar_mapeo_columnas(df_general)
        if COL_HBL not in df_general.columns:
            raise HTTPException(status_code=400, detail="Falta columna HBL en el archivo General")

        contenido_ventas = await file_ventas.read()
        df_ventas = cargar_excel(contenido_ventas, None)
        df_ventas, _ = aplicar_mapeo_columnas(df_ventas)
        if COL_HBL not in df_ventas.columns:
            raise HTTPException(status_code=400, detail="Falta columna HBL en el archivo de Ventas")

        df_general, _ = limpiar_manifiesto(df_general)
        df_ventas, _ = limpiar_manifiesto(df_ventas)

        hbls_ventas = set(df_ventas[COL_HBL].astype(str).str.strip().tolist())
        df_filtrado = df_general[~df_general[COL_HBL].astype(str).str.strip().isin(hbls_ventas)].copy()

        if len(df_filtrado) == 0:
            raise HTTPException(status_code=400, detail="El resultado de la resta está vacío")

        df_filtrado = marcar_paradas(df_filtrado)
        df_filtrado = enriquecer_df_con_estados(df_filtrado)

        provincias = ordenar_provincias(df_filtrado[COL_PROVINCIA].dropna().unique().tolist())
        resumen = []
        for prov in provincias:
            df_p = df_filtrado[df_filtrado[COL_PROVINCIA] == prov]
            municipios = sorted(df_p[COL_MUNICIPIO].dropna().unique().tolist())
            resumen.append({"provincia": prov, "hbls": len(df_p), "paradas": int(df_p["Paradas"].sum()), "bultos": int(df_p["Bultos (Cant.)"].sum()), "municipios": municipios})

        nombre_archivo = file_general.filename
        hash_archivo = hashlib.md5(contenido_general).hexdigest() + "_resta"
        manifiesto_id = guardar_manifiesto(nombre_archivo, df_filtrado, resumen, hash_archivo)

        # Generar Excel del resultado
        detalle = preparar_salida(df_filtrado).reset_index(drop=True)

        # Guardar en un buffer de memoria en lugar de en disco
        excel_buffer = BytesIO()
        with pd.ExcelWriter(excel_buffer, engine="openpyxl") as writer:
            detalle.to_excel(writer, sheet_name="Datos", index=False)
        excel_buffer.seek(0)
        excel_bytes = excel_buffer.read()

        # Subir a Supabase Storage
        nombre_archivo_storage = f"manifiesto_{manifiesto_id}.xlsx"
        try:
            supabase.storage.from_("manifiestos").upload(
                path=nombre_archivo_storage,
                file=excel_bytes,
                file_options={"content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
            )
        except Exception:
            supabase.storage.from_("manifiestos").update(
                path=nombre_archivo_storage,
                file=excel_bytes,
                file_options={"content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
            )

        return {"status": "success", "manifiesto_id": manifiesto_id, "total_filas": len(df_filtrado), "provincias": resumen}

    except HTTPException as he:
        raise he
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error interno: {str(e)}")


# ============================================================
# BUSCAR PARADAS POR MUNICIPIO (NUEVO)
# ============================================================
@router.post("/buscar-por-municipio/{municipio}")
async def buscar_por_municipio(
    municipio: str,
    manifiesto_id: int = Form(...),
):
    from app.core.database import obtener_hbls
    from app.services.paradas_service import resumen_paradas, marcar_paradas
    
    # 1. Traemos los HBLs de ese municipio Y DE ESE MANIFIESTO, por páginas
    # (el listado tiene un tope de 200) para no truncar municipios grandes.
    hbls = []
    pagina = 1
    while True:
        datos = obtener_hbls(
            manifiesto_id, pagina=pagina, por_pagina=200, provincia=municipio
        )
        hbls.extend(datos["hbls"])
        if pagina >= datos["total_paginas"] or not datos["hbls"]:
            break
        pagina += 1
    
    if not hbls:
        return {"paradas": []}
        
    # 2. Convertimos a DataFrame
    df = pd.DataFrame(hbls)
    
    # 3. Renombramos las columnas a los nombres que usa el servicio
    df = df.rename(columns={
        "hbl": COL_HBL, "provincia": COL_PROVINCIA, "municipio": COL_MUNICIPIO, 
        "direccion": COL_DIRECCION, "remitente": "Nombre y Apellidos del REMITENTE:",
        "destinatario": "Nombre y Apellidos del DESTINATARIO:", "telefono": "Teléfono del DESTINATARIO",
        "contenido": "Contenido del paquete (Descripción)", "bultos": COL_BULTOS,
        "peso": "Peso (Kg)", "parada": "Paradas", "estado": "Estado"
    })
    
    # 4. Usamos las MISMAS funciones que usa la vista de provincia
    df = marcar_paradas(df)
    resumen = resumen_paradas(df)
    
    # 5. Devolvemos el mismo JSON que la vista de provincia
    return {
        "provincia": municipio,
        "total_paradas": int(df["Paradas"].sum()),
        "total_hbls": len(df),
        "total_hbls_sin_filtro": len(df),
        "paradas": resumen.fillna("").to_dict(orient="records"),
    }