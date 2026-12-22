"""
Rutas de reparto.

Cada municipio de un manifiesto se asigna a un repartidor. Con las paradas de
sus municipios se calcula el orden de visita más corto desde su punto de
salida (una base del catálogo) o, si no tiene, desde la cabecera provincial,
usando las coordenadas guardadas en `geocodificaciones`.

Las direcciones son texto libre y no todas se pueden ubicar, así que la
precisión se devuelve junto a cada parada: "direccion" (exacta), "municipio"
(aproximada) o ninguna (sin ubicar).
"""
import re
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from psycopg2.errors import UniqueViolation
from pydantic import BaseModel

from app.api.routes.manifiestos import (
    verificar_admin,
    verificar_lector,
    verificar_repartidor,
)
from app.core.config import (
    COL_BULTOS,
    COL_DIRECCION,
    COL_HBL,
    COL_MUNICIPIO,
    COL_PROVINCIA,
)
from app.core.database import (
    actualizar_punto_partida,
    asignar_municipios,
    crear_repartidor,
    eliminar_correccion,
    eliminar_punto_partida,
    eliminar_repartidor,
    renombrar_repartidor,
    guardar_asignacion,
    guardar_correccion,
    guardar_geocodificaciones,
    guardar_punto_partida,
    guardar_salida,
    listar_puntos_partida,
    listar_repartidores,
    municipio_de_hbl,
    municipios_de_repartidor,
    obtener_asignaciones,
    obtener_correcciones,
    obtener_geocodificaciones,
    obtener_hbls_de_provincia,
    obtener_manifiesto,
    obtener_salida,
    provincias_de_repartidor,
    repartidor_de_usuario,
)
from app.services.estados_service import enriquecer_df_con_estados, guardar_estado
from app.services.paradas_service import ordenar_provincias
from app.services.excel_exporter import (
    exportar_ruta_repartidor_excel,
    exportar_rutas_repartidor_excel,
)
from app.services.geocoding_service import (
    GeocodificacionError,
    buscar_candidatos,
    geocodificar_paradas,
    geocodificar_texto,
)
from app.services.paradas_service import marcar_paradas
from app.services.tarifas_service import aplicar_tarifas, importe_de_paradas
from app.services.rutas_service import (
    aplicar_ubicacion,
    clave_origen,
    clave_parada,
    ordenar_paradas,
    resolver_origen,
)

router = APIRouter(
    prefix="/rutas",
    tags=["Rutas"],
    dependencies=[Depends(verificar_lector)],
)

# Una parada en estos estados ya no hay que visitarla.
ESTADOS_CERRADOS = {"Entregada", "Devuelto Almacén"}

# Estados que puede poner el repartidor desde su ruta: solo cerrar la parada.
# El resto (Pendiente, Despachada) es cosa del admin.
ESTADOS_REPARTIDOR = ("Entregada", "Devuelto Almacén")

# Nombre de cada columna de la tabla `hbls` en el DataFrame que esperan los
# servicios de paradas (mismo mapeo que usa la carga del manifiesto).
_COLUMNAS_BD = {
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


class RepartidorNuevo(BaseModel):
    nombre: str


class Asignacion(BaseModel):
    manifiesto_id: int
    provincia: str
    municipio: str
    repartidor: Optional[str] = None


class AsignacionMultiple(BaseModel):
    manifiesto_id: int
    provincia: str
    repartidor: str


class CorreccionParada(BaseModel):
    provincia: str
    municipio: str
    direccion: str
    direccion_corregida: Optional[str] = None
    lat: float
    lon: float


class BusquedaDireccion(BaseModel):
    direccion: str
    municipio: str
    provincia: str


class PuntoPartidaNuevo(BaseModel):
    nombre: str
    direccion: str = ""
    lat: float
    lon: float


class AsignacionSalida(BaseModel):
    provincia: str
    repartidor: str
    punto_id: Optional[int] = None


class CabeceraProvincial(BaseModel):
    lat: float
    lon: float


class BusquedaSalida(BaseModel):
    direccion: str
    municipio: str = ""
    provincia: str = ""


class EstadoRepartidor(BaseModel):
    manifiesto_id: int
    hbl: str
    estado: str


# ============================================================
# PARADAS DE LA PROVINCIA
# ============================================================
def _primer_texto(serie) -> str:
    """Primer valor no vacío de una columna, para destinatario y teléfono."""
    for valor in serie.tolist():
        if valor is None or pd.isna(valor):
            continue
        texto = str(valor).strip()
        if texto and texto.lower() != "nan":
            return texto
    return ""


def _paradas_de_provincia(manifiesto_id: int, provincia: str) -> list[dict]:
    """
    Paradas de una provincia con sus HBLs, bultos, peso y estado.

    Se calculan con el mismo agrupado que el resumen de provincias, así que los
    números coinciden con los que ya muestra la app.
    """
    filas = obtener_hbls_de_provincia(manifiesto_id, provincia)
    if not filas:
        raise HTTPException(
            status_code=404,
            detail="Esa provincia no tiene HBLs en este manifiesto",
        )

    df = pd.DataFrame(filas).rename(columns=_COLUMNAS_BD)
    df = marcar_paradas(enriquecer_df_con_estados(df))

    paradas = []
    for _, grupo in df.groupby("_grupo_id", sort=False):
        primera = grupo.iloc[0]
        municipio = str(primera[COL_MUNICIPIO])
        direccion = str(primera[COL_DIRECCION])
        estados = {str(e).strip() for e in grupo["Estado"].tolist() if str(e).strip()}
        hbls = [str(h) for h in grupo[COL_HBL].tolist()]
        # Estado de cada HBL por separado: una parada puede llevar varios y no
        # tienen por qué estar todos igual. Así el repartidor ve y cambia cada
        # uno desde «Mi ruta».
        estados_hbl = {
            hbl: (str(estado).strip() or "Pendiente")
            for hbl, estado in zip(hbls, grupo["Estado"].tolist())
        }

        paradas.append(
            {
                "clave": clave_parada(provincia, municipio, direccion),
                "municipio": municipio,
                "direccion": direccion,
                # La del manifiesto: es la que identifica la parada al corregirla.
                "direccion_original": direccion,
                "remitente": _primer_texto(grupo["Nombre y Apellidos del REMITENTE:"])
                if "Nombre y Apellidos del REMITENTE:" in grupo.columns
                else "",
                "destinatario": _primer_texto(
                    grupo["Nombre y Apellidos del DESTINATARIO:"]
                ),
                "telefono": _primer_texto(grupo["Teléfono del DESTINATARIO"]),
                "hbls": hbls,
                "estados_hbl": estados_hbl,
                "bultos": int(pd.to_numeric(grupo[COL_BULTOS], errors="coerce").fillna(0).sum()),
                "peso": float(
                    pd.to_numeric(grupo["Peso (Kg)"], errors="coerce").fillna(0).sum()
                ),
                "estado": next(iter(estados)) if len(estados) == 1 else "Mixto",
            }
        )

    # El precio va con la parada, no con el manifiesto: se calcula cada vez con
    # las tarifas vigentes.
    return aplicar_tarifas(paradas, provincia)


def _aplicar_coordenadas(parada: dict, guardadas: dict, correcciones: dict) -> None:
    """Copia a la parada su corrección manual o sus coordenadas guardadas."""
    aplicar_ubicacion(
        parada, guardadas.get(parada["clave"]), correcciones.get(parada["clave"])
    )


def _coordenadas_de_origen(provincia: str, guardadas: dict):
    dato = guardadas.get(clave_origen(provincia))
    if dato and dato["lat"] is not None and dato["lon"] is not None:
        return (dato["lat"], dato["lon"])
    return None


# ============================================================
# REPARTIDORES
# ============================================================
@router.get("/repartidores", dependencies=[Depends(verificar_admin)])
def obtener_repartidores():
    """Repartidores dados de alta. Es el panel de trabajo del admin."""
    return {"repartidores": listar_repartidores()}


@router.post("/repartidores", dependencies=[Depends(verificar_admin)])
def nuevo_repartidor(datos: RepartidorNuevo):
    nombre = datos.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre no puede estar vacío")
    if not crear_repartidor(nombre):
        raise HTTPException(status_code=409, detail="Ese repartidor ya existe")
    return {"repartidores": listar_repartidores()}


@router.put("/repartidores/{nombre}", dependencies=[Depends(verificar_admin)])
def editar_repartidor(nombre: str, datos: RepartidorNuevo):
    """Cambia el nombre del repartidor sin perder municipios, base ni cuenta."""
    nuevo = datos.nombre.strip()
    if not nuevo:
        raise HTTPException(status_code=400, detail="El nombre no puede estar vacío")
    resultado = renombrar_repartidor(nombre, nuevo)
    if resultado == "no_existe":
        raise HTTPException(status_code=404, detail="Ese repartidor no existe")
    if resultado == "duplicado":
        raise HTTPException(status_code=409, detail="Ese repartidor ya existe")
    return {"repartidores": listar_repartidores()}


@router.delete("/repartidores/{nombre}", dependencies=[Depends(verificar_admin)])
def borrar_repartidor(nombre: str):
    """Borra el repartidor y deja sus municipios sin asignar."""
    eliminar_repartidor(nombre)
    return {"repartidores": listar_repartidores()}


@router.put("/asignaciones", dependencies=[Depends(verificar_admin)])
def asignar_municipio(datos: Asignacion):
    """Asigna un municipio a un repartidor (o lo deja sin asignar)."""
    repartidor = (datos.repartidor or "").strip() or None
    if repartidor and repartidor not in listar_repartidores():
        raise HTTPException(status_code=404, detail="Ese repartidor no existe")
    guardar_asignacion(
        datos.manifiesto_id, datos.provincia, datos.municipio, repartidor
    )
    return {"municipio": datos.municipio, "repartidor": repartidor}


@router.put("/asignaciones/todos", dependencies=[Depends(verificar_admin)])
def asignar_todos_los_municipios(datos: AsignacionMultiple):
    """Asigna de una vez todos los municipios de la provincia a un repartidor."""
    repartidor = (datos.repartidor or "").strip()
    if not repartidor:
        raise HTTPException(status_code=400, detail="Elige un repartidor")
    if repartidor not in listar_repartidores():
        raise HTTPException(status_code=404, detail="Ese repartidor no existe")
    paradas = _paradas_de_provincia(datos.manifiesto_id, datos.provincia)
    municipios = sorted({parada["municipio"] for parada in paradas})
    if not municipios:
        raise HTTPException(
            status_code=404, detail="La provincia no tiene municipios que asignar"
        )
    asignar_municipios(
        datos.manifiesto_id, datos.provincia, municipios, repartidor
    )
    return {"repartidor": repartidor, "municipios": municipios}


# ============================================================
# PUNTOS DE PARTIDA (BASES DE SALIDA)
# ============================================================
@router.get("/puntos-partida", dependencies=[Depends(verificar_admin)])
def obtener_puntos_partida():
    """Bases de salida reutilizables entre manifiestos. Solo del admin."""
    return {"puntos": listar_puntos_partida()}


def _validar_punto_partida(datos: PuntoPartidaNuevo) -> tuple[str, str]:
    """Nombre y dirección limpios, o error 400 si no sirven."""
    nombre = datos.nombre.strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="El nombre no puede estar vacío")
    if not -90 <= datos.lat <= 90:
        raise HTTPException(status_code=400, detail="La latitud debe estar entre -90 y 90")
    if not -180 <= datos.lon <= 180:
        raise HTTPException(status_code=400, detail="La longitud debe estar entre -180 y 180")
    return nombre, datos.direccion.strip()


@router.post("/puntos-partida", dependencies=[Depends(verificar_admin)])
def crear_punto_partida(datos: PuntoPartidaNuevo):
    """Crea una base de salida (o actualiza la que tenga ese nombre)."""
    nombre, direccion = _validar_punto_partida(datos)
    punto_id = guardar_punto_partida(nombre, direccion, datos.lat, datos.lon)
    return {"id": punto_id, "puntos": listar_puntos_partida()}


@router.put("/puntos-partida/{punto_id}", dependencies=[Depends(verificar_admin)])
def editar_punto_partida(punto_id: int, datos: PuntoPartidaNuevo):
    """
    Cambia nombre, dirección y coordenadas de una base.

    Conserva su id, así que los repartidores que salen de ella siguen
    asignados y la ruta se recalcula con los datos nuevos.
    """
    nombre, direccion = _validar_punto_partida(datos)
    try:
        actualizada = actualizar_punto_partida(
            punto_id, nombre, direccion, datos.lat, datos.lon
        )
    except UniqueViolation as error:
        raise HTTPException(
            status_code=409, detail="Ya existe otra base con ese nombre"
        ) from error
    if not actualizada:
        raise HTTPException(status_code=404, detail="Ese punto de partida no existe")
    return {"id": punto_id, "puntos": listar_puntos_partida()}


@router.post("/puntos-partida/buscar", dependencies=[Depends(verificar_admin)])
def buscar_punto_partida(datos: BusquedaSalida):
    """
    Lugares que OpenStreetMap encuentra para una base de salida.

    Devuelve todos los candidatos para que el operador elija el correcto. Si
    la dirección completa no aparece, responde con el municipio marcado como
    aproximado.
    """
    if not (datos.direccion.strip() or datos.municipio.strip()):
        raise HTTPException(status_code=400, detail="Escribe una dirección para buscar")

    try:
        resultados, respaldo = buscar_candidatos(
            datos.direccion, datos.municipio, datos.provincia
        )
    except GeocodificacionError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    return {
        "resultados": resultados,
        "respaldo": respaldo,
        "mensaje": None
        if resultados
        else "El mapa no encontró esa dirección. Prueba con el municipio o "
        "escribe las coordenadas a mano.",
    }


@router.delete("/puntos-partida/{punto_id}", dependencies=[Depends(verificar_admin)])
def borrar_punto_partida(punto_id: int):
    """Borra una base; los repartidores que salían de ella vuelven a la cabecera."""
    eliminar_punto_partida(punto_id)
    return {"puntos": listar_puntos_partida()}


# ============================================================
# CABECERA PROVINCIAL (PUNTO DE SALIDA POR DEFECTO)
# ============================================================
@router.put("/cabeceras/{provincia}", dependencies=[Depends(verificar_admin)])
def editar_cabecera_provincial(provincia: str, datos: CabeceraProvincial):
    """
    Fija las coordenadas de la cabecera provincial de una provincia.

    Es el punto de salida de los repartidores que no tienen una base asignada.
    Se guarda con la clave de origen, que es la que lee el cálculo de la ruta.
    """
    if not -90 <= datos.lat <= 90:
        raise HTTPException(status_code=400, detail="La latitud debe estar entre -90 y 90")
    if not -180 <= datos.lon <= 180:
        raise HTTPException(status_code=400, detail="La longitud debe estar entre -180 y 180")
    guardar_geocodificaciones(
        [(clave_origen(provincia), datos.lat, datos.lon, "manual")]
    )
    return {"provincia": provincia, "lat": datos.lat, "lon": datos.lon}


# ============================================================
# MI RUTA (PERFIL DEL REPARTIDOR)
# ============================================================
# Estas rutas van antes de "/{manifiesto_id}": si no, FastAPI tomaría "mios"
# como el id de un manifiesto. El nombre del repartidor sale siempre de la
# sesión (verificar_repartidor), nunca de la URL ni del cuerpo.
def _sin_tarifas(ruta: dict) -> dict:
    """
    Copia de la ruta sin el tipo ni el precio de cada parada.

    Las tarifas son del admin: el repartidor ve lo que se paga en total, no lo
    que cuesta cada parada. El Excel se arma con la ruta completa para que el
    pie lleve los importes que sí ve.
    """
    return {
        **ruta,
        "paradas": [
            {clave: valor for clave, valor in parada.items()
             if clave not in ("tipo", "precio")}
            for parada in ruta.get("paradas") or []
        ],
    }


def _resumen_de_provincia(manifiesto_id: int, nombre: str, provincia: str) -> dict:
    """Totales de la ruta de un repartidor en una provincia."""
    ruta = _ruta_calculada(manifiesto_id, nombre, provincia, False)
    paradas = ruta["paradas"]
    return {
        "provincia": provincia,
        "municipios": ruta.get("municipios", []),
        "paradas": ruta["total_paradas"],
        "hbls": sum(len(parada["hbls"]) for parada in paradas),
        "bultos": ruta["total_bultos"],
        "peso": ruta["total_peso"],
        "importe": ruta["total_importe"],
        "paradas_entregadas": ruta["paradas_entregadas"],
        "importe_entregadas": ruta["importe_entregadas"],
        "pendientes": sum(
            1 for parada in paradas if parada["estado"] not in ESTADOS_CERRADOS
        ),
        "distancia_km": ruta["distancia_km"],
    }


@router.post("/mios/estado")
def cambiar_estado_repartidor(
    datos: EstadoRepartidor,
    user: dict = Depends(verificar_repartidor),
):
    """
    El repartidor marca un HBL de su ruta como Entregada o Devuelto Almacén.

    Solo puede tocar HBLs de los municipios que tiene asignados en ese
    manifiesto. El usuario del cambio sale del token, así que el historial
    guarda quién lo hizo.
    """
    if datos.estado not in ESTADOS_REPARTIDOR:
        raise HTTPException(
            status_code=400,
            detail="Estado inválido. Solo puede ser: "
            + ", ".join(ESTADOS_REPARTIDOR),
        )
    hbl = datos.hbl.strip()
    if not hbl:
        raise HTTPException(status_code=400, detail="Falta el HBL")

    ubicacion = municipio_de_hbl(datos.manifiesto_id, hbl)
    if ubicacion is None:
        raise HTTPException(
            status_code=404, detail="Ese HBL no está en este manifiesto"
        )

    asignados = set(
        municipios_de_repartidor(datos.manifiesto_id, user["repartidor"])
    )
    if ubicacion not in asignados:
        raise HTTPException(
            status_code=403,
            detail="Ese HBL no es de tus municipios asignados",
        )

    cambio = guardar_estado(hbl, datos.estado, usuario=user.get("sub"))
    return {"hbl": hbl, "estado": datos.estado, "cambiado": cambio}


@router.get("/mios")
def mis_provincias(
    manifiesto_id: int = Query(...),
    user: dict = Depends(verificar_repartidor),
):
    """Provincias y totales que tiene asignados la cuenta que pregunta."""
    nombre = user["repartidor"]
    # De oeste a este, igual que en el resto de la app: la consulta a la base
    # trae las provincias por nombre.
    provincias = [
        _resumen_de_provincia(manifiesto_id, nombre, provincia)
        for provincia in ordenar_provincias(
            provincias_de_repartidor(manifiesto_id, nombre)
        )
    ]
    return {
        "repartidor": nombre,
        "manifiesto_id": manifiesto_id,
        "provincias": provincias,
        "totales": {
            "provincias": len(provincias),
            "paradas": sum(p["paradas"] for p in provincias),
            "hbls": sum(p["hbls"] for p in provincias),
            "bultos": sum(p["bultos"] for p in provincias),
            "peso": round(sum(p["peso"] for p in provincias), 1),
            "importe": round(sum(p["importe"] for p in provincias), 2),
            "pendientes": sum(p["pendientes"] for p in provincias),
            "paradas_entregadas": sum(
                p["paradas_entregadas"] for p in provincias
            ),
            "importe_entregadas": round(
                sum(p["importe_entregadas"] for p in provincias), 2
            ),
        },
    }


@router.get("/mios/excel")
def mi_ruta_completa_excel(
    manifiesto_id: int = Query(...),
    user: dict = Depends(verificar_repartidor),
):
    """
    Descarga en un solo Excel todas las provincias del repartidor.

    Cada provincia va en su hoja, con todos sus HBL y paradas, y delante un
    resumen con lo que se paga en cada una y en total.
    """
    nombre = user["repartidor"]
    rutas = [
        _ruta_calculada(manifiesto_id, nombre, provincia, False)
        for provincia in ordenar_provincias(
            provincias_de_repartidor(manifiesto_id, nombre)
        )
    ]
    if not rutas:
        raise HTTPException(
            status_code=404,
            detail="No tienes provincias asignadas en este manifiesto",
        )

    excel = exportar_rutas_repartidor_excel(
        rutas, manifiesto=_nombre_de_manifiesto(manifiesto_id)
    )
    return Response(
        content=excel,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{_nombre_de_archivo(nombre, "todas las provincias")}"'
        },
    )


@router.get("/mios/{provincia}")
def mi_ruta_de_provincia(
    provincia: str,
    manifiesto_id: int = Query(...),
    user: dict = Depends(verificar_repartidor),
):
    """Ruta ordenada del repartidor en una provincia.

    Si la provincia no es suya, `_ruta_calculada` no encuentra municipios y
    devuelve la ruta vacía: la cuenta no ve paradas de otro. Tampoco ve
    tarifas: cada parada viaja sin su tipo ni su precio.
    """
    return _sin_tarifas(
        _ruta_calculada(manifiesto_id, user["repartidor"], provincia, False)
    )


@router.get("/mios/{provincia}/excel")
def mi_ruta_de_provincia_excel(
    provincia: str,
    manifiesto_id: int = Query(...),
    user: dict = Depends(verificar_repartidor),
):
    """Descarga la provincia del repartidor con sus paradas, HBL y bultos."""
    nombre = user["repartidor"]
    ruta = _ruta_calculada(manifiesto_id, nombre, provincia, False)
    excel = exportar_ruta_repartidor_excel(
        ruta, manifiesto=_nombre_de_manifiesto(manifiesto_id)
    )

    return Response(
        content=excel,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{_nombre_de_archivo(nombre, provincia)}"'
        },
    )


# ============================================================
# RESUMEN DE LA PROVINCIA
# ============================================================
@router.get("/{manifiesto_id}", dependencies=[Depends(verificar_admin)])
def resumen_de_rutas(manifiesto_id: int, provincia: str = Query(...)):
    """
    Municipios de la provincia con su repartidor y el estado de las coordenadas.

    Solo del admin: el reparto consulta su ruta en /rutas/mios, filtrada por sus
    municipios asignados.
    """
    paradas = _paradas_de_provincia(manifiesto_id, provincia)
    asignaciones = obtener_asignaciones(manifiesto_id, provincia)
    claves = [p["clave"] for p in paradas]
    guardadas = obtener_geocodificaciones(claves)
    correcciones = obtener_correcciones(claves)

    municipios = {}
    for parada in paradas:
        datos = municipios.setdefault(
            parada["municipio"],
            {
                "municipio": parada["municipio"],
                "paradas": 0,
                "bultos": 0,
                "ubicadas": 0,
                "importe": 0.0,
                "paradas_entregadas": 0,
                "importe_entregadas": 0.0,
                "repartidor": asignaciones.get(parada["municipio"]),
            },
        )
        datos["paradas"] += 1
        datos["bultos"] += parada["bultos"]
        datos["importe"] += parada["precio"]
        if parada["estado"] == "Entregada":
            datos["paradas_entregadas"] += 1
            datos["importe_entregadas"] += parada["precio"]
        ubicada = correcciones.get(parada["clave"]) or guardadas.get(parada["clave"], {})
        if ubicada.get("lat") is not None:
            datos["ubicadas"] += 1

    for datos in municipios.values():
        datos["importe"] = round(datos["importe"], 2)
        datos["importe_entregadas"] = round(datos["importe_entregadas"], 2)

    nombres = listar_repartidores()
    repartidores = []
    for nombre in nombres:
        suyos = [m for m in municipios.values() if m["repartidor"] == nombre]
        repartidores.append(
            {
                "nombre": nombre,
                "municipios": [m["municipio"] for m in suyos],
                "paradas": sum(m["paradas"] for m in suyos),
                "bultos": sum(m["bultos"] for m in suyos),
                "importe": round(sum(m["importe"] for m in suyos), 2),
                "paradas_entregadas": sum(
                    m["paradas_entregadas"] for m in suyos
                ),
                "importe_entregadas": round(
                    sum(m["importe_entregadas"] for m in suyos), 2
                ),
            }
        )

    sin_entrada = sum(
        1
        for p in paradas
        if p["clave"] not in guardadas and p["clave"] not in correcciones
    )
    fallidas = sum(
        1
        for p in paradas
        if p["clave"] not in correcciones
        and guardadas.get(p["clave"], {}).get("precision") == "fallida"
    )
    corregidas = len(correcciones)
    importes = importe_de_paradas(paradas)

    return {
        "provincia": provincia,
        "municipios": sorted(municipios.values(), key=lambda m: m["municipio"]),
        "repartidores": repartidores,
        "total_paradas": len(paradas),
        "total_bultos": sum(p["bultos"] for p in paradas),
        "total_importe": importes["total_importe"],
        "paradas_entregadas": importes["paradas_entregadas"],
        "importe_entregadas": importes["importe_entregadas"],
        "pendientes_geocodificar": sin_entrada,
        "fallidas": fallidas,
        "corregidas": corregidas,
    }


@router.get("/{manifiesto_id}/salida", dependencies=[Depends(verificar_admin)])
def salida_de_ruta(
    manifiesto_id: int,
    provincia: str = Query(...),
    repartidor: str = Query(...),
):
    """Punto desde el que arranca la ruta del repartidor. Solo del admin."""
    guardadas = obtener_geocodificaciones([clave_origen(provincia)])
    origen = resolver_origen(
        obtener_salida(manifiesto_id, provincia, repartidor),
        _coordenadas_de_origen(provincia, guardadas),
    )
    return {"origen": origen}


@router.put("/{manifiesto_id}/salida", dependencies=[Depends(verificar_admin)])
def asignar_salida(manifiesto_id: int, datos: AsignacionSalida):
    """Fija de qué base sale el repartidor (sin punto, vuelve a la cabecera)."""
    repartidor = datos.repartidor.strip()
    if not repartidor:
        raise HTTPException(status_code=400, detail="Hay que indicar el repartidor")
    if datos.punto_id is not None and datos.punto_id not in {
        punto["id"] for punto in listar_puntos_partida()
    }:
        raise HTTPException(status_code=404, detail="Ese punto de partida no existe")

    guardar_salida(manifiesto_id, datos.provincia, repartidor, datos.punto_id)
    return {"repartidor": repartidor, "punto_id": datos.punto_id}


# ============================================================
# RUTA DE UN REPARTIDOR
# ============================================================
def _ruta_calculada(
    manifiesto_id: int, nombre: str, provincia: str, solo_pendientes: bool
) -> dict:
    """
    Paradas del repartidor ordenadas de la más cercana a la siguiente.

    La ruta arranca en la base de salida del repartidor o, si no tiene una
    asignada, en la cabecera de la provincia (geocodificada como
    "Provincia, Cuba"). Termina en la última entrega: es un recorrido abierto,
    no un ida y vuelta a la base. La usan la pantalla y el Excel, para que la
    hoja salga en el mismo orden.
    """
    paradas = _paradas_de_provincia(manifiesto_id, provincia)
    asignaciones = obtener_asignaciones(manifiesto_id, provincia)
    municipios = {m for m, r in asignaciones.items() if r == nombre}

    if not municipios:
        return {
            "repartidor": nombre,
            "provincia": provincia,
            "paradas": [],
            "distancia_km": 0,
            "total_paradas": 0,
            "total_bultos": 0,
            "total_peso": 0,
            "total_importe": 0,
            "paradas_entregadas": 0,
            "importe_entregadas": 0,
            "sin_ubicar": 0,
            "aproximadas": 0,
            "origen": None,
            "mensaje": "Este repartidor no tiene municipios asignados en esta provincia.",
        }

    paradas = [p for p in paradas if p["municipio"] in municipios]

    # El pago al repartidor cuenta solo las paradas entregadas, aunque la
    # pantalla esté ocultando las cerradas para trabajar.
    entregadas = [p for p in paradas if p["estado"] == "Entregada"]
    pago = {
        "paradas_entregadas": len(entregadas),
        "importe_entregadas": round(sum(p["precio"] for p in entregadas), 2),
    }

    if solo_pendientes:
        paradas = [p for p in paradas if p["estado"] not in ESTADOS_CERRADOS]

    guardadas = obtener_geocodificaciones(
        [p["clave"] for p in paradas] + [clave_origen(provincia)]
    )
    correcciones = obtener_correcciones([p["clave"] for p in paradas])
    for parada in paradas:
        _aplicar_coordenadas(parada, guardadas, correcciones)

    origen = resolver_origen(
        obtener_salida(manifiesto_id, provincia, nombre),
        _coordenadas_de_origen(provincia, guardadas),
    )
    punto_origen = (
        (origen["lat"], origen["lon"]) if origen["tipo"] != "primera_parada" else None
    )
    resultado = ordenar_paradas(punto_origen, paradas)

    ordenadas = []
    for posicion, parada in enumerate(resultado["orden"], start=1):
        parada["orden"] = posicion
        ordenadas.append(parada)

    return {
        "repartidor": nombre,
        "provincia": provincia,
        "municipios": sorted(municipios),
        "origen": origen,
        "paradas": ordenadas,
        "distancia_km": resultado["distancia_km"],
        "total_paradas": len(ordenadas),
        "total_bultos": sum(p["bultos"] for p in ordenadas),
        "total_peso": round(sum(p["peso"] for p in ordenadas), 1),
        "total_importe": round(sum(p["precio"] for p in ordenadas), 2),
        **pago,
        "sin_ubicar": sum(1 for p in ordenadas if p["lat"] is None),
        "aproximadas": sum(1 for p in ordenadas if p["precision"] == "municipio"),
        "mensaje": None,
    }


def _nombre_de_manifiesto(manifiesto_id: int) -> str:
    """Nombre del manifiesto sin extensión, para la cabecera de la hoja."""
    try:
        meta = obtener_manifiesto(manifiesto_id)
    except Exception:
        meta = None
    nombre = (meta or {}).get("nombre_archivo") or ""
    nombre = re.sub(r"\.(xlsx|xls)$", "", nombre, flags=re.IGNORECASE).strip()
    return nombre or f"Manifiesto_{manifiesto_id}"


def _nombre_de_archivo(nombre: str, provincia: str) -> str:
    """Nombre del Excel de la ruta, sin caracteres que molesten al guardarlo."""
    partes = [
        re.sub(r"[^A-Za-z0-9_-]+", "_", texto).strip("_")
        for texto in (nombre, provincia)
    ]
    return "ruta_" + "_".join(parte for parte in partes if parte) + ".xlsx"


def _exigir_ruta_propia(payload: dict, nombre: str) -> None:
    """
    Solo el admin y el propio repartidor consultan una ruta.

    El admin trabaja con cualquier repartidor del manifiesto. El invitado no
    entra: su pantalla no es este panel, y el reparto tiene su ruta en
    /rutas/mios.
    """
    rol = payload.get("role")
    if rol == "admin":
        return
    propio = (
        repartidor_de_usuario(payload.get("sub")) if rol == "repartidor" else None
    )
    if not propio or propio != nombre:
        raise HTTPException(
            status_code=403, detail="Solo puedes consultar tu propia ruta"
        )


@router.get("/{manifiesto_id}/repartidor/{nombre}")
def ruta_de_repartidor(
    manifiesto_id: int,
    nombre: str,
    provincia: str = Query(...),
    solo_pendientes: bool = Query(True),
    payload: dict = Depends(verificar_lector),
):
    """Ruta del repartidor con sus paradas ya ordenadas.

    El admin ve el tipo y el precio de cada parada; el repartidor, solo los
    totales.
    """
    _exigir_ruta_propia(payload, nombre)
    ruta = _ruta_calculada(manifiesto_id, nombre, provincia, solo_pendientes)
    return _sin_tarifas(ruta) if payload.get("role") == "repartidor" else ruta


@router.get("/{manifiesto_id}/repartidor/{nombre}/excel")
def exportar_ruta_de_repartidor(
    manifiesto_id: int,
    nombre: str,
    provincia: str = Query(...),
    payload: dict = Depends(verificar_lector),
):
    """Descarga la ruta en Excel, en el mismo orden que la pantalla.

    La hoja lleva siempre todas las paradas de la ruta, con todos sus HBL y
    todos los estados: el filtro de cerradas es para trabajar en pantalla, pero
    el Excel es el justificante del pago y tiene que cuadrar entero.
    """
    _exigir_ruta_propia(payload, nombre)
    ruta = _ruta_calculada(manifiesto_id, nombre, provincia, False)
    excel = exportar_ruta_repartidor_excel(
        ruta, manifiesto=_nombre_de_manifiesto(manifiesto_id)
    )

    return Response(
        content=excel,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{_nombre_de_archivo(nombre, provincia)}"'
        },
    )


# ============================================================
# GEOCODIFICACIÓN
# ============================================================
@router.post("/{manifiesto_id}/geocodificar", dependencies=[Depends(verificar_admin)])
def preparar_coordenadas(
    manifiesto_id: int,
    provincia: str = Query(...),
    limite: int = Query(20, ge=1, le=50),
):
    """
    Geocodifica las paradas que aún no tienen coordenadas.

    Se hace por tandas (20 por defecto) porque el servicio de mapas admite una
    petición por segundo: la pantalla repite la llamada hasta terminar y muestra
    el avance. Las coordenadas quedan guardadas y no se vuelven a consultar.
    """
    paradas = _paradas_de_provincia(manifiesto_id, provincia)
    por_clave = {p["clave"]: p for p in paradas}
    claves = list(por_clave)

    guardadas = obtener_geocodificaciones(claves + [clave_origen(provincia)])
    corregidas = obtener_correcciones(claves)
    faltan = [
        clave
        for clave in claves
        if clave not in corregidas
        and (clave not in guardadas or guardadas[clave]["precision"] == "fallida")
    ]

    pendientes_antes = len(faltan)
    lote = faltan[:limite]

    try:
        filas = geocodificar_paradas(
            [
                {
                    "clave": clave,
                    "direccion": por_clave[clave]["direccion"],
                    "municipio": por_clave[clave]["municipio"],
                    "provincia": provincia,
                }
                for clave in lote
            ]
        )

        origen_clave = clave_origen(provincia)
        origen_guardado = guardadas.get(origen_clave)
        if origen_guardado is None or origen_guardado["lat"] is None:
            ubicacion = geocodificar_texto(f"{provincia}, Cuba")
            if ubicacion is not None:
                filas.append((origen_clave, ubicacion[0], ubicacion[1], "provincia"))
    except GeocodificacionError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    guardar_geocodificaciones(filas)

    despues = obtener_geocodificaciones(claves + [clave_origen(provincia)])
    resultados_lote = {fila[0]: fila[3] for fila in filas}
    pendientes = sum(
        1
        for clave in claves
        if clave not in corregidas
        and (clave not in despues or despues[clave]["precision"] == "fallida")
    )

    return {
        "provincia": provincia,
        "procesadas": len(resultados_lote),
        "ubicadas": sum(1 for p in resultados_lote.values() if p in ("direccion", "municipio")),
        "aproximadas": sum(1 for p in resultados_lote.values() if p == "municipio"),
        "fallidas": sum(1 for p in resultados_lote.values() if p == "fallida"),
        "pendientes_antes": pendientes_antes,
        "pendientes": pendientes,
    }


# ============================================================
# CORRECCIONES A MANO
# ============================================================
@router.put("/paradas/correccion", dependencies=[Depends(verificar_admin)])
def corregir_parada(datos: CorreccionParada):
    """
    Fija a mano la ubicación de una parada (y, si se quiere, su dirección).

    La corrección se guarda por la dirección original, así que vale también
    para los demás manifiestos que traigan esa misma parada, y manda sobre lo
    que haya devuelto el geocodificador.
    """
    if not -90 <= datos.lat <= 90:
        raise HTTPException(status_code=400, detail="La latitud debe estar entre -90 y 90")
    if not -180 <= datos.lon <= 180:
        raise HTTPException(status_code=400, detail="La longitud debe estar entre -180 y 180")

    direccion_corregida = (datos.direccion_corregida or "").strip()
    clave = clave_parada(datos.provincia, datos.municipio, datos.direccion)
    guardar_correccion(clave, direccion_corregida or None, datos.lat, datos.lon)

    return {
        "clave": clave,
        "direccion": direccion_corregida or datos.direccion,
        "lat": datos.lat,
        "lon": datos.lon,
    }


@router.delete("/paradas/correccion", dependencies=[Depends(verificar_admin)])
def quitar_correccion(
    provincia: str = Query(...),
    municipio: str = Query(...),
    direccion: str = Query(...),
):
    """Quita la corrección: la parada vuelve a la ubicación del geocodificador."""
    eliminar_correccion(clave_parada(provincia, municipio, direccion))
    return {"status": "ok"}


@router.post("/paradas/buscar", dependencies=[Depends(verificar_admin)])
def buscar_ubicacion(datos: BusquedaDireccion):
    """Busca unas coordenadas para la dirección escrita en el formulario."""
    consulta = f"{datos.direccion}, {datos.municipio}, {datos.provincia}, Cuba"
    try:
        ubicacion = geocodificar_texto(consulta)
    except GeocodificacionError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    if ubicacion is None:
        return {"lat": None, "lon": None}
    return {"lat": ubicacion[0], "lon": ubicacion[1]}
