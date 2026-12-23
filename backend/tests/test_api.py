"""
Pruebas de humo del backend.

Necesitan PostgreSQL: la CI lo levanta como servicio (ver .github/workflows/ci.yml)
y no hablan con Supabase, solo comprueban que la API arranca y responde.

También cubren el historial de estados: cada cambio guarda el usuario del token
y repetir el mismo estado no añade filas.
"""
import os
from io import BytesIO
from urllib.parse import quote

# Se definen antes de importar la app: config.py y database.py leen el entorno.
os.environ.setdefault("SECRET_KEY", "clave-solo-para-pruebas")
os.environ.setdefault(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/manifiesto_test"
)
os.environ.setdefault("SUPABASE_URL", "https://proyecto-de-pruebas.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "clave-solo-para-pruebas")
os.environ.setdefault("ADMIN_USERNAME", "admin")
os.environ.setdefault("ADMIN_PASSWORD", "clave-solo-para-pruebas")
# Orígenes propios para no depender de los de producción.
os.environ.setdefault("CORS_ORIGINS", "http://localhost:3000")

import pandas as pd  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from openpyxl import load_workbook  # noqa: E402

from app.core.config import COL_HBL  # noqa: E402
from app.core.database import (  # noqa: E402
    copiar_asignaciones_anteriores,
    get_db_connection,
    hay_hbls_sin_datos_extra,
    municipios_sin_asignar,
    obtener_estados_por_hbls,
)
from app.api.routes import manifiestos as rutas_manifiestos  # noqa: E402
from app.main import app  # noqa: E402
from app.services.estados_service import enriquecer_df_con_estados  # noqa: E402

ADMIN = (os.environ["ADMIN_USERNAME"], os.environ["ADMIN_PASSWORD"])

# Datos propios de las pruebas del historial, para no tocar los reales.
HBL_USUARIO = "PRUEBA-HISTORIAL-USUARIO"
HBL_DEDUPE = "PRUEBA-HISTORIAL-DEDUPE"
HBL_MASIVO_A = "PRUEBA-HISTORIAL-MASIVO-A"
HBL_MASIVO_B = "PRUEBA-HISTORIAL-MASIVO-B"
HBL_ENRIQUECIDO = "PRUEBA-HISTORIAL-ENRIQUECIDO"
HBL_INVITADO = "PRUEBA-HISTORIAL-INVITADO"
HBL_ESTADO_INVITADO = "PRUEBA-ESTADO-INVITADO"
USUARIO_PRUEBA = "prueba_historial"
CLAVE_PRUEBA = "clave-solo-para-pruebas"

# Cuentas y etiquetas de reparto de las pruebas del vínculo usuarios.repartidor.
USUARIO_REPARTIDOR = "prueba_repartidor"
USUARIO_REPARTIDOR_2 = "prueba_repartidor_2"
USUARIO_GUEST_ACCESO = "prueba_guest_acceso"
USUARIO_GUEST_EXPORTACION = "prueba_guest_exportacion"
REPARTIDOR_ACCESO = "Repartidor Prueba Acceso"
REPARTIDOR_ACCESO_2 = "Repartidor Prueba Acceso 2"

# Etiquetas y cuentas de las pruebas de /mi-ruta: cada repartidor ve solo lo suyo.
REPARTIDOR_MIO_A = "Repartidor Prueba Ruta A"
REPARTIDOR_MIO_B = "Repartidor Prueba Ruta B"
USUARIO_MIO_A = "prueba_mi_ruta_a"
USUARIO_MIO_B = "prueba_mi_ruta_b"

# Manifiesto propio para probar el listado filtrado por parada.
HASH_MANIFIESTO_PARADA = "prueba-hbls-por-parada"
HBL_PARADA = ["PRUEBA-PARADA-A", "PRUEBA-PARADA-B", "PRUEBA-PARADA-OTRA"]
HBL_PARADA_AJENA = "PRUEBA-PARADA-D"


@pytest.fixture(scope="module")
def cliente():
    # El lifespan crea las tablas y el admin definido en el entorno. Se usa
    # https para que el cliente envíe la cookie Secure de la sesión.
    with TestClient(app, base_url="https://testserver") as cliente:
        yield cliente


def _borrar_datos_de_prueba():
    """Deja limpias las filas que crean estas pruebas (CI y ejecuciones locales)."""
    hbls = [
        HBL_USUARIO,
        HBL_DEDUPE,
        HBL_MASIVO_A,
        HBL_MASIVO_B,
        HBL_ENRIQUECIDO,
        HBL_INVITADO,
        HBL_ESTADO_INVITADO,
        *HBL_PARADA,
        HBL_PARADA_AJENA,
    ]
    usuarios = [
        USUARIO_PRUEBA,
        USUARIO_REPARTIDOR,
        USUARIO_REPARTIDOR_2,
        USUARIO_GUEST_ACCESO,
        USUARIO_GUEST_EXPORTACION,
        USUARIO_MIO_A,
        USUARIO_MIO_B,
    ]
    repartidores = [
        REPARTIDOR_ACCESO,
        REPARTIDOR_ACCESO_2,
        REPARTIDOR_MIO_A,
        REPARTIDOR_MIO_B,
    ]
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM entregas_historial WHERE hbl = ANY(%s)", (hbls,)
            )
            cursor.execute("DELETE FROM entregas WHERE hbl = ANY(%s)", (hbls,))
            cursor.execute("DELETE FROM hbls WHERE hbl = ANY(%s)", (hbls,))
            cursor.execute("DELETE FROM usuarios WHERE username = ANY(%s)", (usuarios,))
            cursor.execute(
                "DELETE FROM repartidores WHERE nombre = ANY(%s)", (repartidores,)
            )
            # Los HBLs del manifiesto de prueba caen con él (ON DELETE CASCADE).
            cursor.execute(
                "DELETE FROM manifiestos WHERE hash_archivo = %s",
                (HASH_MANIFIESTO_PARADA,),
            )
        conn.commit()
    finally:
        conn.close()


@pytest.fixture(scope="module", autouse=True)
def datos_de_prueba_limpios(cliente):
    # Depende de cliente para que el lifespan haya creado las tablas.
    _borrar_datos_de_prueba()
    yield
    _borrar_datos_de_prueba()


def _login(cliente: TestClient, username: str, password: str) -> None:
    """Inicia sesión: el token queda solo en la cookie httpOnly del cliente."""
    respuesta = cliente.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert respuesta.status_code == 200, respuesta.text
    assert "access_token" not in respuesta.json()


def _crear_guest(cliente: TestClient) -> None:
    """Crea la cuenta de invitado que usan las pruebas de permisos."""
    _login(cliente, *ADMIN)
    _borrar_guest(cliente)
    creado = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_GUEST_ACCESO,
            "password": CLAVE_PRUEBA,
            "role": "guest",
        },
    )
    assert creado.status_code == 200, creado.text


def _borrar_guest(cliente: TestClient) -> None:
    """Deja la base como estaba: la cuenta la crean varias pruebas."""
    _login(cliente, *ADMIN)
    cliente.delete(f"/api/usuarios/{USUARIO_GUEST_ACCESO}")


def _historial(cliente: TestClient, hbl: str) -> list:
    respuesta = cliente.get(f"/api/manifiestos/historial/{hbl}")
    assert respuesta.status_code == 200, respuesta.text
    return respuesta.json()["historial"]


def test_health(cliente):
    respuesta = cliente.get("/health")
    assert respuesta.status_code == 200
    assert respuesta.json() == {"status": "healthy"}


def test_raiz(cliente):
    respuesta = cliente.get("/")
    assert respuesta.status_code == 200
    assert respuesta.json()["status"] == "ok"


def test_login_correcto(cliente):
    cliente.cookies.clear()
    respuesta = cliente.post(
        "/api/auth/login", json={"username": ADMIN[0], "password": ADMIN[1]}
    )
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["role"] == "admin"
    assert cuerpo["username"] == ADMIN[0]
    assert "access_token" not in cuerpo
    assert "token_type" not in cuerpo
    assert respuesta.headers["set-cookie"].startswith("token=")


def test_login_con_password_incorrecta(cliente):
    respuesta = cliente.post(
        "/api/auth/login", json={"username": ADMIN[0], "password": "incorrecta"}
    )
    assert respuesta.status_code == 401


def test_lista_sin_cookie(cliente):
    cliente.cookies.clear()
    assert cliente.get("/api/manifiestos/lista").status_code == 401


def test_lista_con_cookie(cliente):
    _login(cliente, *ADMIN)
    respuesta = cliente.get("/api/manifiestos/lista")
    assert respuesta.status_code == 200
    assert "manifiestos" in respuesta.json()


def test_lista_con_cookie_invalida(cliente):
    cliente.cookies.clear()
    respuesta = cliente.get(
        "/api/manifiestos/lista", headers={"Cookie": "token=no-es-un-token"}
    )
    assert respuesta.status_code == 401


def test_el_historial_guarda_el_usuario_del_token(cliente):
    """El usuario sale del token: un 'usuario' en el cuerpo no lo suplanta."""
    _login(cliente, *ADMIN)
    respuesta = cliente.post(
        "/api/manifiestos/estado",
        json={"hbl": HBL_USUARIO, "estado": "Despachada", "usuario": "suplantado"},
    )
    assert respuesta.status_code == 200, respuesta.text

    historial = _historial(cliente, HBL_USUARIO)
    assert len(historial) == 1
    assert historial[0]["usuario"] == ADMIN[0]
    assert historial[0]["estado"] == "Despachada"
    assert historial[0]["fecha_hora"]


def test_repetir_el_mismo_estado_no_duplica_el_historial(cliente):
    _login(cliente, *ADMIN)
    url = "/api/manifiestos/estado"

    primero = cliente.post(
        url,
        json={"hbl": HBL_DEDUPE, "estado": "Despachada"},
    )
    assert primero.status_code == 200, primero.text
    historial = _historial(cliente, HBL_DEDUPE)
    assert len(historial) == 1
    fecha_del_cambio = historial[0]["fecha_hora"]

    # Repetir el mismo estado responde bien pero no deja rastro nuevo.
    repetido = cliente.post(
        url,
        json={"hbl": HBL_DEDUPE, "estado": "Despachada"},
    )
    assert repetido.status_code == 200, repetido.text
    historial = _historial(cliente, HBL_DEDUPE)
    assert len(historial) == 1
    assert historial[0]["fecha_hora"] == fecha_del_cambio

    # Un cambio real sí se registra.
    cambio = cliente.post(
        url,
        json={"hbl": HBL_DEDUPE, "estado": "Entregada"},
    )
    assert cambio.status_code == 200, cambio.text
    assert len(_historial(cliente, HBL_DEDUPE)) == 2


def test_los_estados_masivos_tampoco_duplican_el_historial(cliente):
    _login(cliente, *ADMIN)
    hbls = [HBL_MASIVO_A, HBL_MASIVO_B]
    cuerpo = {"hbls": hbls, "estado": "Pendiente"}
    url = "/api/manifiestos/estados-masivos"

    primero = cliente.post(url, json=cuerpo)
    assert primero.status_code == 200, primero.text
    assert primero.json()["hbls_actualizados"] == 2

    repetido = cliente.post(url, json=cuerpo)
    assert repetido.status_code == 200, repetido.text
    assert repetido.json()["hbls_actualizados"] == 0

    for hbl in hbls:
        historial = _historial(cliente, hbl)
        assert len(historial) == 1
        assert historial[0]["estado"] == "Pendiente"
        assert historial[0]["usuario"] == ADMIN[0]


def test_el_login_deja_el_token_en_una_cookie_http_only(cliente):
    """El JWT viaja en una cookie httpOnly y esa cookie basta para autorizar."""
    cliente.cookies.clear()
    try:
        respuesta = cliente.post(
            "/api/auth/login",
            json={"username": ADMIN[0], "password": ADMIN[1]},
        )
        assert respuesta.status_code == 200, respuesta.text

        cookie = respuesta.headers["set-cookie"]
        assert cookie.startswith("token=")
        atributos = cookie.lower()
        assert "httponly" in atributos
        assert "secure" in atributos
        # El frontend reenvía /api desde su propio origen, así que la cookie
        # viaja same-origin y no necesita SameSite=None.
        assert "samesite=lax" in atributos
        assert "samesite=none" not in atributos

        assert "access_token" not in respuesta.json()

        # Sin cabecera Authorization: el cliente solo tiene la cookie emitida.
        lista = cliente.get("/api/manifiestos/lista")
        assert lista.status_code == 200, lista.text

        # El logout la borra y deja de autorizar.
        salida = cliente.post("/api/auth/logout")
        assert salida.status_code == 200, salida.text
        assert cliente.get("/api/manifiestos/lista").status_code == 401
    finally:
        cliente.cookies.clear()


def test_no_admite_contrasenas_cortas_ni_roles_fuera_del_enum(cliente):
    _login(cliente, *ADMIN)
    corta = cliente.post(
        "/api/usuarios/",
        json={"username": "prueba_validacion", "password": "1234567", "role": "guest"},
    )
    assert corta.status_code == 422, corta.text

    rol = cliente.post(
        "/api/usuarios/",
        json={"username": "prueba_validacion", "password": "12345678", "role": "superadmin"},
    )
    assert rol.status_code == 422, rol.text


def test_el_enriquecido_solo_consulta_los_hbls_del_dataframe(cliente):
    _login(cliente, *ADMIN)
    respuesta = cliente.post(
        "/api/manifiestos/estado",
        json={"hbl": HBL_ENRIQUECIDO, "estado": "Despachada"},
    )
    assert respuesta.status_code == 200, respuesta.text

    # La consulta trae solo el HBL pedido, no el resto de la tabla.
    assert obtener_estados_por_hbls([HBL_ENRIQUECIDO]) == {
        HBL_ENRIQUECIDO: "Despachada"
    }

    df = pd.DataFrame(
        {COL_HBL: [HBL_ENRIQUECIDO, "PRUEBA-HISTORIAL-SIN-ESTADO"]}
    )
    resultado = enriquecer_df_con_estados(df)
    assert resultado["Estado"].tolist() == ["Despachada", "Pendiente"]


def _crear_manifiesto_con_paradas(datos_extra: str | None = "{}") -> int:
    """Manifiesto de prueba con dos HBLs en una dirección y uno en otra.

    Con `datos_extra=None` se simula un manifiesto cargado antes de que las
    columnas extra (M3, carnet...) se guardaran en `hbls`.
    """
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM manifiestos WHERE hash_archivo = %s",
                (HASH_MANIFIESTO_PARADA,),
            )
            cursor.execute(
                """
                INSERT INTO manifiestos (
                    nombre_archivo, hash_archivo, fecha_subida, total_filas,
                    total_provincias, total_paradas, total_bultos, resumen_json
                ) VALUES ('prueba.xlsx', %s, '', 3, 1, 2, 3, '[]')
                RETURNING id
                """,
                (HASH_MANIFIESTO_PARADA,),
            )
            manifiesto_id = cursor.fetchone()[0]
            for hbl, direccion in [
                (HBL_PARADA[0], "CALLE 1"),
                (HBL_PARADA[1], "CALLE 1"),
                (HBL_PARADA[2], "CALLE 2"),
            ]:
                cursor.execute(
                    """
                    INSERT INTO hbls (
                        manifiesto_id, hbl, provincia, municipio, direccion,
                        remitente, destinatario, telefono, contenido,
                        bultos, peso, parada, datos_extra
                    ) VALUES (%s, %s, 'PROVINCIA-PRUEBA', 'MUNICIPIO-PRUEBA', %s, '', '', '', '', 1, 1.5, 1, %s)
                    """,
                    (manifiesto_id, hbl, direccion, datos_extra),
                )
        conn.commit()
    finally:
        conn.close()
    return manifiesto_id


def test_los_hbls_se_piden_filtrados_por_parada(cliente):
    """La ficha de una parada trae sus HBLs sin recorrer toda la provincia."""
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()

    respuesta = cliente.get(
        f"/api/manifiestos/{manifiesto_id}/hbls",
        params={
            "municipio": "MUNICIPIO-PRUEBA",
            "direccion": "CALLE 1",
            "por_pagina": 200,
        },
    )
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["total"] == 2
    assert [h["hbl"] for h in cuerpo["hbls"]] == [HBL_PARADA[0], HBL_PARADA[1]]

    # Sin dirección vienen el de la otra dirección y los dos de esta.
    todas = cliente.get(
        f"/api/manifiestos/{manifiesto_id}/hbls",
        params={"municipio": "MUNICIPIO-PRUEBA"},
    )
    assert todas.status_code == 200, todas.text
    assert todas.json()["total"] == 3


def test_el_resumen_de_provincia_sale_de_la_tabla_hbls(cliente):
    """La vista de provincia no lee el Excel: agrupa las filas de `hbls`.

    El entorno de pruebas apunta a un Supabase de mentira, así que si el
    endpoint intentara descargar el archivo original fallaría.
    """
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()
    url = f"/api/manifiestos/{manifiesto_id}/provincia/PROVINCIA-PRUEBA"

    respuesta = cliente.post(url)
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["total_hbls"] == 3
    assert cuerpo["total_hbls_sin_filtro"] == 3
    assert cuerpo["total_paradas"] == 2
    assert [(p["Dirección"], p["Cant HBLs"], p["Bultos"]) for p in cuerpo["paradas"]] == [
        ("CALLE 1", 2, 2),
        ("CALLE 2", 1, 1),
    ]

    # Un filtro sin resultados deja el resumen vacío pero conserva el total de
    # la provincia, que es el que muestra la cabecera.
    filtrado = cliente.post(url, data={"estado": "Entregada"})
    assert filtrado.status_code == 200, filtrado.text
    assert filtrado.json()["total_hbls"] == 0
    assert filtrado.json()["total_paradas"] == 0
    assert filtrado.json()["total_hbls_sin_filtro"] == 3

    ajeno = cliente.post(f"/api/manifiestos/{manifiesto_id}/provincia/OTRA-PROVINCIA")
    assert ajeno.status_code == 404, ajeno.text


def _agregar_municipio(manifiesto_id: int, hbl: str, municipio: str) -> None:
    """Suma una parada de otro municipio al manifiesto de prueba."""
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO hbls (
                    manifiesto_id, hbl, provincia, municipio, direccion,
                    remitente, destinatario, telefono, contenido,
                    bultos, peso, parada, datos_extra
                ) VALUES (%s, %s, 'PROVINCIA-PRUEBA', %s, 'CALLE 3', '', '', '', '', 1, 1, 1, '{}')
                """,
                (manifiesto_id, hbl, municipio),
            )
        conn.commit()
    finally:
        conn.close()


def test_asignar_todos_los_municipios_de_una_vez(cliente):
    """Un solo gesto asigna los municipios de la provincia a un repartidor."""
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()
    _agregar_municipio(manifiesto_id, "PRUEBA-PARADA-C", "OTRO-MUNICIPIO")
    repartidor = "PRUEBA-REPARTIDOR"
    datos = {
        "manifiesto_id": manifiesto_id,
        "provincia": "PROVINCIA-PRUEBA",
        "repartidor": repartidor,
    }

    alta = cliente.post("/api/rutas/repartidores", json={"nombre": repartidor})
    assert alta.status_code == 200, alta.text
    try:
        respuesta = cliente.put("/api/rutas/asignaciones/todos", json=datos)
        assert respuesta.status_code == 200, respuesta.text
        assert respuesta.json()["municipios"] == [
            "MUNICIPIO-PRUEBA",
            "OTRO-MUNICIPIO",
        ]

        resumen = cliente.get(
            f"/api/rutas/{manifiesto_id}", params={"provincia": "PROVINCIA-PRUEBA"}
        )
        assert resumen.status_code == 200, resumen.text
        assert [m["repartidor"] for m in resumen.json()["municipios"]] == [
            repartidor,
            repartidor,
        ]

        # Un repartidor que no existe se rechaza sin tocar las asignaciones.
        ajeno = cliente.put(
            "/api/rutas/asignaciones/todos", json={**datos, "repartidor": "NO-EXISTE"}
        )
        assert ajeno.status_code == 404, ajeno.text
        assert [
            m["repartidor"]
            for m in cliente.get(
                f"/api/rutas/{manifiesto_id}",
                params={"provincia": "PROVINCIA-PRUEBA"},
            ).json()["municipios"]
        ] == [repartidor, repartidor]
    finally:
        cliente.delete(f"/api/rutas/repartidores/{repartidor}")


def test_editar_repartidor_conserva_municipios_y_cuenta(cliente):
    """Renombrar un repartidor actualiza sus municipios y su cuenta."""
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()
    viejo = "PRUEBA-EDITAR-REPARTIDOR"
    nuevo = "PRUEBA-EDITAR-REPARTIDOR-NUEVO"
    otro = "PRUEBA-EDITAR-OTRO"
    usuario = "prueba_editar_repartidor"

    cliente.delete(f"/api/usuarios/{usuario}")
    for nombre in (viejo, nuevo, otro):
        cliente.delete(f"/api/rutas/repartidores/{nombre}")

    try:
        assert cliente.post(
            "/api/rutas/repartidores", json={"nombre": viejo}
        ).status_code == 200
        assert cliente.post(
            "/api/rutas/repartidores", json={"nombre": otro}
        ).status_code == 200
        asignado = cliente.put(
            "/api/rutas/asignaciones/todos",
            json={
                "manifiesto_id": manifiesto_id,
                "provincia": "PROVINCIA-PRUEBA",
                "repartidor": viejo,
            },
        )
        assert asignado.status_code == 200, asignado.text
        resumen = cliente.get(
            f"/api/rutas/{manifiesto_id}", params={"provincia": "PROVINCIA-PRUEBA"}
        )
        antes = resumen.json()["municipios"]
        assert antes and all(m["repartidor"] == viejo for m in antes)
        creado = cliente.post(
            "/api/usuarios/",
            json={
                "username": usuario,
                "password": CLAVE_PRUEBA,
                "role": "repartidor",
                "repartidor": viejo,
            },
        )
        assert creado.status_code == 200, creado.text

        # Un nombre vacío o ya usado se rechaza sin tocar nada.
        assert cliente.put(
            f"/api/rutas/repartidores/{viejo}", json={"nombre": "   "}
        ).status_code == 400
        assert cliente.put(
            f"/api/rutas/repartidores/{viejo}", json={"nombre": otro}
        ).status_code == 409

        cambio = cliente.put(
            f"/api/rutas/repartidores/{viejo}", json={"nombre": nuevo}
        )
        assert cambio.status_code == 200, cambio.text
        assert nuevo in cambio.json()["repartidores"]
        assert viejo not in cambio.json()["repartidores"]

        resumen = cliente.get(
            f"/api/rutas/{manifiesto_id}", params={"provincia": "PROVINCIA-PRUEBA"}
        )
        assert resumen.status_code == 200, resumen.text
        assert [m["repartidor"] for m in resumen.json()["municipios"]] == [
            nuevo for _ in antes
        ]
        fila = next(
            u
            for u in cliente.get("/api/usuarios/").json()
            if u["username"] == usuario
        )
        assert fila["repartidor"] == nuevo

        # La cuenta sigue vinculada al repartidor con su nombre nuevo.
        _login(cliente, usuario, CLAVE_PRUEBA)
        perfil = cliente.get("/api/usuarios/perfil/repartidor")
        assert perfil.status_code == 200, perfil.text
        assert perfil.json()["repartidor"] == nuevo
        assert cliente.put(
            f"/api/rutas/repartidores/{nuevo}", json={"nombre": "Otro nombre"}
        ).status_code == 403
    finally:
        _login(cliente, *ADMIN)
        cliente.delete(f"/api/usuarios/{usuario}")
        for nombre in (viejo, nuevo, otro):
            cliente.delete(f"/api/rutas/repartidores/{nombre}")


def test_un_manifiesto_nuevo_copia_las_asignaciones_del_anterior(cliente):
    """Al cargar un manifiesto, cada municipio hereda su repartidor anterior."""
    hashes = ["prueba-copiar-viejo-1", "prueba-copiar-viejo-2", "prueba-copiar-nuevo"]
    repartidores = ["PRUEBA-COPIAR-ANA", "PRUEBA-COPIAR-LUIS"]

    def _borrar():
        conn = get_db_connection()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    "DELETE FROM manifiestos WHERE hash_archivo = ANY(%s)", (hashes,)
                )
                cursor.execute(
                    "DELETE FROM repartidores WHERE nombre = ANY(%s)", (repartidores,)
                )
            conn.commit()
        finally:
            conn.close()

    def _manifiesto(hash_archivo: str, fecha: str, paradas: list, asignaciones: list) -> int:
        """Crea un manifiesto con sus HBLs y sus asignaciones."""
        conn = get_db_connection()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    """
                    INSERT INTO manifiestos (
                        nombre_archivo, hash_archivo, fecha_subida, total_filas,
                        total_provincias, total_paradas, total_bultos, resumen_json
                    ) VALUES ('prueba.xlsx', %s, %s, %s, 1, 1, 1, '[]')
                    RETURNING id
                    """,
                    (hash_archivo, fecha, len(paradas)),
                )
                manifiesto_id = cursor.fetchone()[0]
                for provincia, municipio in paradas:
                    cursor.execute(
                        """
                        INSERT INTO hbls (
                            manifiesto_id, hbl, provincia, municipio, direccion,
                            remitente, destinatario, telefono, contenido,
                            bultos, peso, parada, datos_extra
                        ) VALUES (%s, %s, %s, %s, 'CALLE 1', '', '', '', '', 1, 1, 1, '{}')
                        """,
                        (manifiesto_id, f"{hash_archivo}-{municipio}", provincia, municipio),
                    )
                for provincia, municipio, repartidor in asignaciones:
                    cursor.execute(
                        """
                        INSERT INTO asignaciones_repartidor
                            (manifiesto_id, provincia, municipio, repartidor)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (manifiesto_id, provincia, municipio, repartidor),
                    )
            conn.commit()
        finally:
            conn.close()
        return manifiesto_id

    _borrar()
    try:
        conn = get_db_connection()
        try:
            with conn.cursor() as cursor:
                for nombre in repartidores:
                    cursor.execute(
                        "INSERT INTO repartidores (nombre) VALUES (%s)", (nombre,)
                    )
            conn.commit()
        finally:
            conn.close()

        # Dos manifiestos viejos: en el más reciente ANA pasa a LUIS en M1.
        _manifiesto(
            hashes[0],
            "2026-01-01 10:00:00",
            [("PROV-A", "M1"), ("PROV-A", "M2"), ("PROV-A", "JAGÜEY GRANDE")],
            [
                ("PROV-A", "M1", repartidores[0]),
                ("PROV-A", "M2", repartidores[0]),
                ("PROV-A", "JAGÜEY GRANDE", repartidores[0]),
            ],
        )
        _manifiesto(
            hashes[1],
            "2026-01-02 10:00:00",
            [("PROV-A", "M1")],
            [("PROV-A", "M1", repartidores[1])],
        )
        nuevo = _manifiesto(
            hashes[2],
            "2026-01-03 10:00:00",
            [
                ("PROV-A", "M1"),
                ("PROV-A", "M2"),
                ("PROV-A", "M3"),
                ("PROV-A", "jaguey grande"),
                ("PROV-B", "M1"),
            ],
            [],
        )

        assert copiar_asignaciones_anteriores(nuevo) == 3

        conn = get_db_connection()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    "SELECT provincia, municipio, repartidor "
                    "FROM asignaciones_repartidor WHERE manifiesto_id = %s",
                    (nuevo,),
                )
                asignadas = {
                    (provincia, municipio): repartidor
                    for provincia, municipio, repartidor in cursor.fetchall()
                }
        finally:
            conn.close()

        # M1 toma la última asignación (LUIS), M2 la de su último manifiesto
        # (ANA), y los nuevos o de otra provincia quedan sin asignar.
        # El municipio escrito distinto (sin tilde y en minúscula) también se
        # reconoce y se guarda con el nombre del manifiesto nuevo.
        assert asignadas == {
            ("PROV-A", "M1"): repartidores[1],
            ("PROV-A", "M2"): repartidores[0],
            ("PROV-A", "jaguey grande"): repartidores[0],
        }

        # Los municipios nuevos y los de otra provincia salen como sin asignar.
        assert municipios_sin_asignar(nuevo) == [
            {"provincia": "PROV-A", "municipio": "M3"},
            {"provincia": "PROV-B", "municipio": "M1"},
        ]

        # Repetir la copia no cambia nada ni duplica filas.
        assert copiar_asignaciones_anteriores(nuevo) == 0

        # El admin puede reaplicar la copia a un manifiesto ya cargado.
        _login(cliente, *ADMIN)
        respuesta = cliente.post(f"/api/manifiestos/{nuevo}/copiar-asignaciones")
        assert respuesta.status_code == 200
        assert respuesta.json()["asignaciones_copiadas"] == 0
        assert respuesta.json()["municipios_sin_asignar"] == [
            {"provincia": "PROV-A", "municipio": "M3"},
            {"provincia": "PROV-B", "municipio": "M1"},
        ]
    finally:
        _borrar()


def test_las_exportaciones_salen_de_la_tabla_hbls(cliente):
    """Las cuatro exportaciones se generan con las filas guardadas, sin Excel."""
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas(
        datos_extra='{"M3": 1.0, "Categoría/Operación": "ENVIO"}'
    )

    respuestas = {}
    for ruta in (
        "exportar-por-id",
        "exportar-ruta-por-id",
        "exportar-municipios-por-id",
    ):
        respuesta = cliente.post(
            f"/api/manifiestos/{ruta}/{manifiesto_id}/PROVINCIA-PRUEBA"
        )
        assert respuesta.status_code == 200, respuesta.text
        assert respuesta.content[:2] == b"PK"
        respuestas[ruta] = respuesta

    # La fila 1 lleva el nombre del manifiesto: la tabla empieza en la fila 2.
    detalle = pd.read_excel(
        BytesIO(respuestas["exportar-por-id"].content),
        sheet_name="PROVINCIA-PRUEBA",
        header=1,
    )
    assert list(detalle["HBL Número"][:3]) == HBL_PARADA
    # Las columnas del Excel sin campo propio en `hbls` viajan en la exportación.
    assert list(detalle["M3"][:3]) == [1.0, 1.0, 1.0]
    assert list(detalle["Categoría/Operación"][:3]) == ["ENVIO"] * 3

    todas = cliente.post(f"/api/manifiestos/exportar-todas-por-id/{manifiesto_id}")
    assert todas.status_code == 200, todas.text
    hojas = pd.read_excel(BytesIO(todas.content), sheet_name=None, header=1)
    assert "PROVINCIA-PRUEBA" in hojas
    resumen = hojas["Resumen General"]
    assert resumen["Total HBLs"].iloc[0] == 3
    assert resumen["Total Paradas"].iloc[0] == 2


def test_el_excel_completo_lo_bajan_admin_y_guest_y_no_el_reparto(cliente):
    # El invitado baja el Excel completo de todas las provincias y el de una
    # provincia. La hoja de ruta y el desglose por municipios siguen siendo
    # solo del admin, y el reparto tiene su propia descarga filtrada.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, *ADMIN)
    cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_GUEST_EXPORTACION,
            "password": CLAVE_PRUEBA,
            "role": "guest",
        },
    )
    _login(cliente, USUARIO_GUEST_EXPORTACION, CLAVE_PRUEBA)

    todas = cliente.post(f"/api/manifiestos/exportar-todas-por-id/{manifiesto_id}")
    assert todas.status_code == 200, todas.text
    assert todas.content[:2] == b"PK"
    provincia = cliente.post(
        f"/api/manifiestos/exportar-por-id/{manifiesto_id}/PROVINCIA-PRUEBA"
    )
    assert provincia.status_code == 200, provincia.text

    for url in (
        f"/api/manifiestos/exportar-ruta-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
        f"/api/manifiestos/exportar-municipios-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
    ):
        respuesta = cliente.post(url)
        assert respuesta.status_code == 403, url

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    for url in (
        f"/api/manifiestos/exportar-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
        f"/api/manifiestos/exportar-ruta-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
        f"/api/manifiestos/exportar-municipios-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
        f"/api/manifiestos/exportar-todas-por-id/{manifiesto_id}",
    ):
        respuesta = cliente.post(url)
        assert respuesta.status_code == 403, url


def test_las_pantallas_de_rutas_son_solo_del_admin(cliente):
    # El resumen de una provincia, la lista de repartidores y la de bases de
    # salida son datos del panel del admin. Ni el invitado ni el reparto los
    # leen; el reparto tiene su propia ruta en /rutas/mios.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    rutas_admin = (
        f"/api/rutas/{manifiesto_id}",
        "/api/rutas/repartidores",
        "/api/rutas/puntos-partida",
    )

    _login(cliente, *ADMIN)
    for url in rutas_admin:
        respuesta = cliente.get(url, params={"provincia": "PROVINCIA-PRUEBA"})
        assert respuesta.status_code == 200, f"{url}: {respuesta.text}"

    # Cuenta de invitado: la misma que usa el resto de pruebas de acceso.
    _crear_guest(cliente)

    try:
        for usuario in (USUARIO_GUEST_ACCESO, USUARIO_MIO_A):
            _login(cliente, usuario, CLAVE_PRUEBA)
            for url in rutas_admin:
                respuesta = cliente.get(
                    url, params={"provincia": "PROVINCIA-PRUEBA"}
                )
                assert respuesta.status_code == 403, (
                    f"{usuario} {url}: {respuesta.text}"
                )

        # El reparto sigue entrando a su ruta, que solo trae sus municipios.
        propia = cliente.get(
            "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
        )
        assert propia.status_code == 200, propia.text
        assert [p["provincia"] for p in propia.json()["provincias"]] == [
            "PROVINCIA-PRUEBA"
        ]
    finally:
        # La cuenta la crean varias pruebas: se deja la base como estaba.
        _borrar_guest(cliente)


def test_una_exportacion_rellena_los_extra_de_un_manifiesto_antiguo(cliente, monkeypatch):
    """Un manifiesto sin columnas extra las recibe del Excel una sola vez."""
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas(datos_extra=None)

    archivo = pd.DataFrame({
        "HBL Número": HBL_PARADA,
        "Bultos (Cant.)": [1, 1, 1],
        "Peso (Kg)": [1.5, 1.5, 1.5],
        "M3": [1.0, 1.0, 1.0],
        "Categoría/Operación": ["ENVIO", "ENVIO", "ENVIO"],
        "Provincia": ["PROVINCIA-PRUEBA"] * 3,
        "Municipio": ["MUNICIPIO-PRUEBA"] * 3,
        "Direccion del destinatario": ["CALLE 1", "CALLE 1", "CALLE 2"],
    })
    lecturas = []

    def archivo_original(_manifiesto_id):
        lecturas.append(_manifiesto_id)
        return archivo

    monkeypatch.setattr(rutas_manifiestos, "_df_desde_archivo", archivo_original)

    url = f"/api/manifiestos/exportar-por-id/{manifiesto_id}/PROVINCIA-PRUEBA"
    primera = cliente.post(url)
    assert primera.status_code == 200, primera.text
    assert len(lecturas) == 1
    assert not hay_hbls_sin_datos_extra(manifiesto_id)

    # La segunda exportación ya no descarga el archivo original.
    segunda = cliente.post(url)
    assert segunda.status_code == 200, segunda.text
    assert len(lecturas) == 1

    detalle = pd.read_excel(BytesIO(segunda.content), sheet_name=0, header=1)
    assert list(detalle["M3"][:3]) == [1.0, 1.0, 1.0]


def test_los_listados_tienen_tope_de_pagina_y_validan_el_estado(cliente):
    _login(cliente, *ADMIN)

    demasiado = cliente.get("/api/manifiestos/hbls?por_pagina=999999")
    assert demasiado.status_code == 422, demasiado.text

    estado_invalido = cliente.get("/api/manifiestos/hbls?estado=Inventado")
    assert estado_invalido.status_code == 400, estado_invalido.text

    filtrado_demasiado = cliente.get("/api/manifiestos/1/hbls?por_pagina=999999")
    assert filtrado_demasiado.status_code == 422, filtrado_demasiado.text

    valido = cliente.get("/api/manifiestos/hbls?por_pagina=200&estado=Pendiente")
    assert valido.status_code == 200, valido.text


def test_cors_acepta_solo_el_origen_configurado(cliente):
    permitido = cliente.get(
        "/health", headers={"Origin": "http://localhost:3000"}
    )
    assert permitido.headers.get("access-control-allow-origin") == "http://localhost:3000"

    ajeno = cliente.get("/health", headers={"Origin": "https://otra-web.example"})
    assert ajeno.headers.get("access-control-allow-origin") is None


# ============================================================
# VÍNCULO USUARIO ↔ REPARTIDOR
# ============================================================
def _crear_repartidor(cliente: TestClient, nombre: str) -> None:
    respuesta = cliente.post("/api/rutas/repartidores", json={"nombre": nombre})
    assert respuesta.status_code == 200, respuesta.text


def test_un_usuario_repartidor_necesita_un_repartidor_que_exista(cliente):
    """Sin repartidor, o con uno que no está dado de alta, no se crea la cuenta."""
    _login(cliente, *ADMIN)
    sin_nombre = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_REPARTIDOR,
            "password": CLAVE_PRUEBA,
            "role": "repartidor",
        },
    )
    assert sin_nombre.status_code == 400, sin_nombre.text

    inventado = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_REPARTIDOR,
            "password": CLAVE_PRUEBA,
            "role": "repartidor",
            "repartidor": "No Existe",
        },
    )
    assert inventado.status_code == 404, inventado.text

    # Ninguno de los dos intentos dejó la cuenta creada.
    listado = cliente.get("/api/usuarios/").json()
    assert all(u["username"] != USUARIO_REPARTIDOR for u in listado)


def test_el_acceso_queda_vinculado_al_repartidor(cliente):
    _login(cliente, *ADMIN)
    for nombre in (REPARTIDOR_ACCESO, REPARTIDOR_ACCESO_2):
        _crear_repartidor(cliente, nombre)

    creado = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_REPARTIDOR,
            "password": CLAVE_PRUEBA,
            "role": "repartidor",
            "repartidor": REPARTIDOR_ACCESO,
        },
    )
    assert creado.status_code == 200, creado.text

    fila = next(
        u
        for u in cliente.get("/api/usuarios/").json()
        if u["username"] == USUARIO_REPARTIDOR
    )
    assert fila["role"] == "repartidor"
    assert fila["repartidor"] == REPARTIDOR_ACCESO


def test_una_cuenta_por_repartidor(cliente):
    """Dos logins no pueden ver la misma ruta: el repartidor es único."""
    _login(cliente, *ADMIN)
    repetido = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_REPARTIDOR_2,
            "password": CLAVE_PRUEBA,
            "role": "repartidor",
            "repartidor": REPARTIDOR_ACCESO,
        },
    )
    assert repetido.status_code == 409, repetido.text


def test_el_repartidor_ve_su_perfil_y_los_demas_no(cliente):
    _login(cliente, USUARIO_REPARTIDOR, CLAVE_PRUEBA)
    perfil = cliente.get("/api/usuarios/perfil/repartidor")
    assert perfil.status_code == 200, perfil.text
    assert perfil.json() == {
        "username": USUARIO_REPARTIDOR,
        "repartidor": REPARTIDOR_ACCESO,
    }

    # Admin y guest no son repartidores aunque tengan sesión válida.
    _login(cliente, *ADMIN)
    assert cliente.get("/api/usuarios/perfil/repartidor").status_code == 403

    assert cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_GUEST_ACCESO,
            "password": CLAVE_PRUEBA,
            "role": "guest",
        },
    ).status_code == 200
    _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
    assert cliente.get("/api/usuarios/perfil/repartidor").status_code == 403


def test_al_cambiar_de_rol_la_cuenta_suelta_el_repartidor(cliente):
    """Dejar de ser repartidor libera el nombre para otra cuenta."""
    _login(cliente, *ADMIN)
    creado = cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_REPARTIDOR_2,
            "password": CLAVE_PRUEBA,
            "role": "repartidor",
            "repartidor": REPARTIDOR_ACCESO_2,
        },
    )
    assert creado.status_code == 200, creado.text

    cambio = cliente.put(f"/api/usuarios/{USUARIO_REPARTIDOR_2}", json={"role": "guest"})
    assert cambio.status_code == 200, cambio.text

    fila = next(
        u
        for u in cliente.get("/api/usuarios/").json()
        if u["username"] == USUARIO_REPARTIDOR_2
    )
    assert fila["role"] == "guest"
    assert fila["repartidor"] is None

    # El repartidor liberado se puede vincular a otra cuenta (que puede
    # haberse creado en una prueba anterior).
    cliente.post(
        "/api/usuarios/",
        json={
            "username": USUARIO_GUEST_ACCESO,
            "password": CLAVE_PRUEBA,
            "role": "guest",
        },
    )
    otro = cliente.put(
        f"/api/usuarios/{USUARIO_GUEST_ACCESO}",
        json={"role": "repartidor", "repartidor": REPARTIDOR_ACCESO_2},
    )
    assert otro.status_code == 200, otro.text


# Va al final: borra la etiqueta que usan las pruebas anteriores.
def test_borrar_el_repartidor_deja_la_cuenta_sin_perfil(cliente):
    _login(cliente, *ADMIN)
    borrado = cliente.delete(
        f"/api/rutas/repartidores/{quote(REPARTIDOR_ACCESO)}"
    )
    assert borrado.status_code == 200, borrado.text

    fila = next(
        u
        for u in cliente.get("/api/usuarios/").json()
        if u["username"] == USUARIO_REPARTIDOR
    )
    assert fila["repartidor"] is None

    # La cuenta sigue entrando, pero ya no tiene perfil de reparto.
    _login(cliente, USUARIO_REPARTIDOR, CLAVE_PRUEBA)
    perfil = cliente.get("/api/usuarios/perfil/repartidor")
    assert perfil.status_code == 403, perfil.text
    assert "repartidor" in perfil.json()["detail"].lower()


# ============================================================
# MI RUTA (PERFIL DEL REPARTIDOR)
# ============================================================
def _agregar_parada(
    manifiesto_id: int, hbl: str, provincia: str, municipio: str
) -> None:
    """Suma una parada en otra provincia, para separar los dos repartidores."""
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO hbls (
                    manifiesto_id, hbl, provincia, municipio, direccion,
                    remitente, destinatario, telefono, contenido,
                    bultos, peso, parada, datos_extra
                ) VALUES (%s, %s, %s, %s, 'CALLE 9', '', '', '', '', 2, 2.5, 1, '{}')
                """,
                (manifiesto_id, hbl, provincia, municipio),
            )
        conn.commit()
    finally:
        conn.close()


def _preparar_dos_repartidores(cliente: TestClient) -> tuple[int, str, str]:
    """Manifiesto con dos municipios y una cuenta vinculada a cada repartidor."""
    _login(cliente, *ADMIN)

    # Las pruebas comparten la base del módulo: se parte de cero para poder
    # repetir el montaje en cada una.
    for usuario in (USUARIO_MIO_A, USUARIO_MIO_B):
        cliente.delete(f"/api/usuarios/{usuario}")
    for nombre in (REPARTIDOR_MIO_A, REPARTIDOR_MIO_B):
        cliente.delete(f"/api/rutas/repartidores/{quote(nombre)}")

    manifiesto_id = _crear_manifiesto_con_paradas()
    _agregar_parada(
        manifiesto_id, HBL_PARADA_AJENA, "OTRA-PROVINCIA", "MUNICIPIO-AJENO"
    )

    for nombre, usuario in (
        (REPARTIDOR_MIO_A, USUARIO_MIO_A),
        (REPARTIDOR_MIO_B, USUARIO_MIO_B),
    ):
        _crear_repartidor(cliente, nombre)
        creado = cliente.post(
            "/api/usuarios/",
            json={
                "username": usuario,
                "password": CLAVE_PRUEBA,
                "role": "repartidor",
                "repartidor": nombre,
            },
        )
        assert creado.status_code == 200, creado.text

    for provincia, municipio, nombre in (
        ("PROVINCIA-PRUEBA", "MUNICIPIO-PRUEBA", REPARTIDOR_MIO_A),
        ("OTRA-PROVINCIA", "MUNICIPIO-AJENO", REPARTIDOR_MIO_B),
    ):
        asignada = cliente.put(
            "/api/rutas/asignaciones",
            json={
                "manifiesto_id": manifiesto_id,
                "provincia": provincia,
                "municipio": municipio,
                "repartidor": nombre,
            },
        )
        assert asignada.status_code == 200, asignada.text

    return manifiesto_id, REPARTIDOR_MIO_A, REPARTIDOR_MIO_B


def test_mi_ruta_solo_trae_lo_asignado_a_la_cuenta(cliente):
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    propia = cliente.get("/api/rutas/mios", params={"manifiesto_id": manifiesto_id})
    assert propia.status_code == 200, propia.text
    cuerpo = propia.json()
    assert cuerpo["repartidor"] == REPARTIDOR_MIO_A
    assert [p["provincia"] for p in cuerpo["provincias"]] == ["PROVINCIA-PRUEBA"]
    assert cuerpo["provincias"][0]["municipios"] == ["MUNICIPIO-PRUEBA"]
    # El municipio tiene dos paradas (CALLE 1 con dos HBL y CALLE 2 con uno).
    assert cuerpo["totales"]["paradas"] == 2
    assert cuerpo["totales"]["hbls"] == 3
    assert cuerpo["totales"]["bultos"] == 3

    detalle = cliente.get(
        "/api/rutas/mios/PROVINCIA-PRUEBA",
        params={"manifiesto_id": manifiesto_id},
    )
    assert detalle.status_code == 200, detalle.text
    paradas = detalle.json()["paradas"]
    assert [p["municipio"] for p in paradas] == [
        "MUNICIPIO-PRUEBA",
        "MUNICIPIO-PRUEBA",
    ]
    assert sorted(h for p in paradas for h in p["hbls"]) == sorted(HBL_PARADA)
    assert sum(p["bultos"] for p in paradas) == 3
    # El repartidor no ve tarifas: ninguna parada lleva tipo ni precio.
    for parada in paradas:
        assert "precio" not in parada
        assert "tipo" not in parada

    # Una provincia que existe pero es de otro no devuelve ninguna parada.
    ajena = cliente.get(
        "/api/rutas/mios/OTRA-PROVINCIA",
        params={"manifiesto_id": manifiesto_id},
    )
    assert ajena.status_code == 200, ajena.text
    assert ajena.json()["paradas"] == []

    excel = cliente.get(
        "/api/rutas/mios/PROVINCIA-PRUEBA/excel",
        params={"manifiesto_id": manifiesto_id},
    )
    assert excel.status_code == 200, excel.text
    assert excel.content[:2] == b"PK"

    # El otro repartidor ve su municipio y solo el suyo.
    _login(cliente, USUARIO_MIO_B, CLAVE_PRUEBA)
    otro = cliente.get(
        "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
    ).json()
    assert [p["provincia"] for p in otro["provincias"]] == ["OTRA-PROVINCIA"]
    assert otro["provincias"][0]["municipios"] == ["MUNICIPIO-AJENO"]
    assert otro["totales"]["paradas"] == 1
    assert otro["totales"]["hbls"] == 1

    suya = cliente.get(
        "/api/rutas/mios/OTRA-PROVINCIA",
        params={"manifiesto_id": manifiesto_id},
    )
    assert len(suya.json()["paradas"]) == 1


def _guardar_remitente(manifiesto_id: int, direccion: str, remitente: str) -> None:
    """Pone un remitente distinto a cada parada del manifiesto de prueba."""
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE hbls SET remitente = %s "
                "WHERE manifiesto_id = %s AND direccion = %s",
                (remitente, manifiesto_id, direccion),
            )
        conn.commit()
    finally:
        conn.close()


def test_mi_ruta_devuelve_el_remitente_de_cada_parada(cliente):
    # La pantalla de Mi ruta busca por remitente: si el campo dejara de viajar
    # en la respuesta, esa búsqueda se quedaría sin datos sin avisar.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)
    _guardar_remitente(manifiesto_id, "CALLE 1", "Remitente Uno")
    _guardar_remitente(manifiesto_id, "CALLE 2", "Remitente Dos")

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    detalle = cliente.get(
        "/api/rutas/mios/PROVINCIA-PRUEBA",
        params={"manifiesto_id": manifiesto_id},
    )
    assert detalle.status_code == 200, detalle.text
    remitentes = {
        parada["direccion"]: parada["remitente"]
        for parada in detalle.json()["paradas"]
    }
    assert remitentes == {"CALLE 1": "Remitente Uno", "CALLE 2": "Remitente Dos"}


def test_el_repartidor_descarga_todas_sus_provincias_en_un_excel(cliente):
    # Un solo archivo con lo que tiene asignado: resumen delante y una hoja por
    # provincia. Nunca incluye provincias de otro repartidor.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    excel = cliente.get(
        "/api/rutas/mios/excel", params={"manifiesto_id": manifiesto_id}
    )
    assert excel.status_code == 200, excel.text
    assert excel.content[:2] == b"PK"

    libro = load_workbook(BytesIO(excel.content))
    assert libro.sheetnames == ["Resumen", "Ruta PROVINCIA-PRUEBA"]

    resumen = libro["Resumen"]
    # Fila 1: nombre del manifiesto; fila 2: cabecera; fila 3: primera provincia.
    fila = {
        celda.value: valor.value
        for celda, valor in zip(resumen[2], resumen[3])
    }
    assert fila["Provincia"] == "PROVINCIA-PRUEBA"
    assert fila["Paradas"] == 2
    assert fila["HBLs"] == 3
    assert fila["Bultos"] == 3

    # Un manifiesto donde no tiene nada no genera un archivo vacío.
    _login(cliente, *ADMIN)
    sin_asignar = _crear_manifiesto_con_paradas()
    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    vacio = cliente.get(
        "/api/rutas/mios/excel", params={"manifiesto_id": sin_asignar}
    )
    assert vacio.status_code == 404, vacio.text

    # Admin y guest no tienen perfil de reparto.
    _login(cliente, *ADMIN)
    assert cliente.get(
        "/api/rutas/mios/excel", params={"manifiesto_id": manifiesto_id}
    ).status_code == 403


def test_el_repartidor_descarga_el_manifiesto_de_sus_municipios(cliente):
    # El mismo "Excel completo" del admin, pero solo con lo asignado: la hoja
    # de la provincia trae sus HBL y nunca los del otro repartidor.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    excel = cliente.get(f"/api/manifiestos/exportar-mis-municipios/{manifiesto_id}")
    assert excel.status_code == 200, excel.text

    hojas = pd.read_excel(BytesIO(excel.content), sheet_name=None, header=1)
    assert list(hojas) == ["PROVINCIA-PRUEBA", "Resumen General"]
    hbls = list(hojas["PROVINCIA-PRUEBA"]["HBL Número"].dropna())
    assert hbls[:3] == HBL_PARADA
    assert "PRUEBA-PARADA-D" not in hbls
    resumen = hojas["Resumen General"]
    assert resumen["Provincia"].iloc[0] == "PROVINCIA-PRUEBA"
    assert "Total a pagar (USD)" not in resumen.columns

    # El pie de la hoja sí lleva los importes a pagar.
    hoja = load_workbook(BytesIO(excel.content))["PROVINCIA-PRUEBA"]
    etiquetas = [
        hoja.cell(row=fila, column=1).value
        for fila in range(1, hoja.max_row + 1)
        if isinstance(hoja.cell(row=fila, column=1).value, str)
    ]
    assert "TOTAL A PAGAR CIUDAD:" in etiquetas
    assert "TOTAL A PAGAR MUNICIPIOS:" in etiquetas
    assert resumen["Total HBLs"].iloc[0] == 3

    # Un manifiesto donde no tiene nada no genera un archivo vacío.
    _login(cliente, *ADMIN)
    sin_asignar = _crear_manifiesto_con_paradas()
    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    assert cliente.get(
        f"/api/manifiestos/exportar-mis-municipios/{sin_asignar}"
    ).status_code == 404

    # Admin y guest no tienen perfil de reparto.
    _login(cliente, *ADMIN)
    assert cliente.get(
        f"/api/manifiestos/exportar-mis-municipios/{manifiesto_id}"
    ).status_code == 403


def _limpiar_estados_de_prueba(hbls: list[str]) -> None:
    """Deja los HBLs como estaban: sin estado guardado ni historial."""
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM entregas_historial WHERE hbl = ANY(%s)", (hbls,)
            )
            cursor.execute("DELETE FROM entregas WHERE hbl = ANY(%s)", (hbls,))
            cursor.execute("UPDATE hbls SET estado = NULL WHERE hbl = ANY(%s)", (hbls,))
        conn.commit()
    finally:
        conn.close()


def test_el_repartidor_no_puede_poner_estados_fuera_de_los_suyos(cliente):
    # Desde Mi ruta el repartidor solo cierra la parada: Entregada o Devuelto
    # Almacén. Pendiente, Despachada o un estado inventado se rechazan.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    for estado in ("Pendiente", "Despachada", "Inventado"):
        respuesta = cliente.post(
            "/api/rutas/mios/estado",
            json={
                "manifiesto_id": manifiesto_id,
                "hbl": HBL_PARADA[2],
                "estado": estado,
            },
        )
        assert respuesta.status_code == 400, f"{estado}: {respuesta.text}"

    # Ningún intento rechazado cambió el estado ni dejó historial.
    detalle = cliente.get(
        "/api/rutas/mios/PROVINCIA-PRUEBA",
        params={"manifiesto_id": manifiesto_id},
    ).json()
    estados = {
        hbl: estado
        for parada in detalle["paradas"]
        for hbl, estado in parada["estados_hbl"].items()
    }
    assert estados[HBL_PARADA[2]] == "Pendiente"

    _login(cliente, *ADMIN)
    assert _historial(cliente, HBL_PARADA[2]) == []


def test_el_repartidor_no_cambia_un_hbl_de_otro_repartidor(cliente):
    # El HBL de prueba en OTRA-PROVINCIA es de REPARTIDOR_MIO_B: la cuenta de A
    # no lo puede tocar. Un HBL que no está en el manifiesto responde 404.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    ajeno = cliente.post(
        "/api/rutas/mios/estado",
        json={
            "manifiesto_id": manifiesto_id,
            "hbl": HBL_PARADA_AJENA,
            "estado": "Entregada",
        },
    )
    assert ajeno.status_code == 403, ajeno.text

    inexistente = cliente.post(
        "/api/rutas/mios/estado",
        json={
            "manifiesto_id": manifiesto_id,
            "hbl": "HBL-QUE-NO-EXISTE",
            "estado": "Entregada",
        },
    )
    assert inexistente.status_code == 404, inexistente.text

    # El HBL del otro repartidor sigue pendiente y sin historial.
    _login(cliente, USUARIO_MIO_B, CLAVE_PRUEBA)
    detalle = cliente.get(
        "/api/rutas/mios/OTRA-PROVINCIA",
        params={"manifiesto_id": manifiesto_id},
    ).json()
    parada = detalle["paradas"][0]
    assert parada["estados_hbl"][HBL_PARADA_AJENA] == "Pendiente"

    _login(cliente, *ADMIN)
    assert _historial(cliente, HBL_PARADA_AJENA) == []


def test_el_repartidor_marca_un_hbl_suyo_y_se_refrescan_los_totales(cliente):
    # Cada HBL tiene su estado: en la parada de CALLE 1 (dos HBL) se marca uno
    # y el otro sigue pendiente. Al cerrar la parada de CALLE 2 (un solo HBL)
    # bajan las pendientes y sube la entregada.
    manifiesto_id, _, _ = _preparar_dos_repartidores(cliente)

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    antes = cliente.get(
        "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
    ).json()
    assert antes["totales"]["pendientes"] == 2
    assert antes["totales"]["paradas_entregadas"] == 0

    try:
        propio = cliente.post(
            "/api/rutas/mios/estado",
            json={
                "manifiesto_id": manifiesto_id,
                "hbl": HBL_PARADA[0],
                "estado": "Entregada",
            },
        )
        assert propio.status_code == 200, propio.text
        assert propio.json() == {
            "hbl": HBL_PARADA[0],
            "estado": "Entregada",
            "cambiado": True,
        }

        detalle = cliente.get(
            "/api/rutas/mios/PROVINCIA-PRUEBA",
            params={"manifiesto_id": manifiesto_id},
        ).json()
        compartida = next(
            p for p in detalle["paradas"] if HBL_PARADA[0] in p["hbls"]
        )
        assert compartida["estados_hbl"][HBL_PARADA[0]] == "Entregada"
        assert compartida["estados_hbl"][HBL_PARADA[1]] == "Pendiente"
        assert compartida["estado"] == "Mixto"

        # La parada de dos HBL aún no está cerrada: los totales no cambian.
        intermedio = cliente.get(
            "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
        ).json()
        assert intermedio["totales"]["pendientes"] == 2
        assert intermedio["totales"]["paradas_entregadas"] == 0

        cerrada = cliente.post(
            "/api/rutas/mios/estado",
            json={
                "manifiesto_id": manifiesto_id,
                "hbl": HBL_PARADA[2],
                "estado": "Entregada",
            },
        )
        assert cerrada.status_code == 200, cerrada.text

        despues = cliente.get(
            "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
        ).json()
        assert despues["totales"]["pendientes"] == 1
        assert despues["totales"]["paradas_entregadas"] == 1

        # Repetir el mismo estado responde bien y no duplica el historial.
        repetida = cliente.post(
            "/api/rutas/mios/estado",
            json={
                "manifiesto_id": manifiesto_id,
                "hbl": HBL_PARADA[2],
                "estado": "Entregada",
            },
        )
        assert repetida.status_code == 200, repetida.text
        assert repetida.json()["cambiado"] is False

        # También puede devolverlo al almacén.
        devuelta = cliente.post(
            "/api/rutas/mios/estado",
            json={
                "manifiesto_id": manifiesto_id,
                "hbl": HBL_PARADA[2],
                "estado": "Devuelto Almacén",
            },
        )
        assert devuelta.status_code == 200, devuelta.text

        tras_devolver = cliente.get(
            "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
        ).json()
        assert tras_devolver["totales"]["pendientes"] == 1
        assert tras_devolver["totales"]["paradas_entregadas"] == 0

        # El historial guarda quién lo hizo: el usuario del token.
        _login(cliente, *ADMIN)
        historial = _historial(cliente, HBL_PARADA[2])
        assert [h["estado"] for h in historial] == [
            "Devuelto Almacén",
            "Entregada",
        ]
        assert all(h["usuario"] == USUARIO_MIO_A for h in historial)
    finally:
        # Deja los HBLs como estaban para las demás pruebas.
        _limpiar_estados_de_prueba([HBL_PARADA[0], HBL_PARADA[2]])


def test_una_cuenta_de_reparto_no_ve_la_ruta_de_otra(cliente):
    manifiesto_id, nombre_a, nombre_b = _preparar_dos_repartidores(cliente)
    params = {"provincia": "PROVINCIA-PRUEBA"}

    _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
    ajeno = cliente.get(
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_b)}", params=params
    )
    assert ajeno.status_code == 403, ajeno.text
    ajeno_excel = cliente.get(
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_b)}/excel",
        params=params,
    )
    assert ajeno_excel.status_code == 403, ajeno_excel.text

    # La suya sí, que es lo que usa la pantalla de Rutas y el perfil.
    propia = cliente.get(
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_a)}", params=params
    )
    assert propia.status_code == 200, propia.text

    # El admin sigue consultando cualquiera desde la pantalla de Rutas.
    _login(cliente, *ADMIN)
    assert cliente.get(
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_b)}", params=params
    ).status_code == 200

    # Admin y guest no tienen perfil de reparto.
    assert cliente.get(
        "/api/rutas/mios", params={"manifiesto_id": manifiesto_id}
    ).status_code == 403


def test_un_invitado_no_lee_la_ruta_ni_el_punto_de_salida(cliente):
    # La ruta de un repartidor y su punto de salida son datos del panel del
    # admin. El invitado los leía con su token y ya no: tampoco el reparto lee
    # el punto de salida de otro.
    manifiesto_id, nombre_a, _ = _preparar_dos_repartidores(cliente)
    params = {
        "provincia": "PROVINCIA-PRUEBA",
        "repartidor": nombre_a,
    }
    urls = (
        f"/api/rutas/{manifiesto_id}/salida",
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_a)}",
        f"/api/rutas/{manifiesto_id}/repartidor/{quote(nombre_a)}/excel",
    )

    _login(cliente, *ADMIN)
    for url in urls:
        respuesta = cliente.get(url, params=params)
        assert respuesta.status_code == 200, f"{url}: {respuesta.text}"

    _crear_guest(cliente)

    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
        for url in urls:
            respuesta = cliente.get(url, params=params)
            assert respuesta.status_code == 403, f"invitado {url}: {respuesta.text}"

        # El reparto consulta su ruta, pero no el punto de salida de otro.
        _login(cliente, USUARIO_MIO_A, CLAVE_PRUEBA)
        salida = cliente.get(
            f"/api/rutas/{manifiesto_id}/salida", params=params
        )
        assert salida.status_code == 403, salida.text
    finally:
        # La cuenta la crean varias pruebas: se deja la base como estaba.
        _borrar_guest(cliente)


def test_las_tarifas_son_solo_del_admin(cliente):
    # Los precios por parada y las cabeceras provinciales se cambian en
    # Configuración, que es del admin. El invitado no los lee: las
    # exportaciones los calculan en el servidor.
    _login(cliente, *ADMIN)
    assert cliente.get("/api/tarifas").status_code == 200

    _crear_guest(cliente)

    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
        assert cliente.get("/api/tarifas").status_code == 403
    finally:
        # La cuenta la crean varias pruebas: se deja la base como estaba.
        _borrar_guest(cliente)


def test_el_invitado_ve_el_estado_pero_no_quien_lo_cambio(cliente):
    # Quién cambia cada estado es una cuenta interna. El invitado sigue viendo
    # los cambios y sus fechas en Registros, pero no el usuario que los hizo.
    _login(cliente, *ADMIN)
    cambio = cliente.post(
        "/api/manifiestos/estado",
        json={"hbl": HBL_INVITADO, "estado": "Despachada"},
    )
    assert cambio.status_code == 200, cambio.text
    assert _historial(cliente, HBL_INVITADO)[0]["usuario"] == ADMIN[0]

    _crear_guest(cliente)

    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
        historial = _historial(cliente, HBL_INVITADO)
        assert len(historial) == 1
        assert historial[0]["estado"] == "Despachada"
        assert historial[0]["fecha_hora"]
        assert "usuario" not in historial[0]
    finally:
        # La cuenta la crean varias pruebas: se deja la base como estaba.
        _borrar_guest(cliente)


def test_solo_el_admin_cambia_el_estado(cliente):
    # El invitado consulta los registros, pero cambiar el estado es del admin.
    # Se prueban el cambio de uno y el masivo, que hacen lo mismo.
    _crear_guest(cliente)

    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
        for url, cuerpo in (
            (
                "/api/manifiestos/estado",
                {"hbl": HBL_ESTADO_INVITADO, "estado": "Entregada"},
            ),
            (
                "/api/manifiestos/estados-masivos",
                {"hbls": [HBL_ESTADO_INVITADO], "estado": "Entregada"},
            ),
        ):
            respuesta = cliente.post(url, json=cuerpo)
            assert respuesta.status_code == 403, f"invitado {url}: {respuesta.text}"
    finally:
        # La cuenta la crean varias pruebas: se deja la base como estaba.
        _borrar_guest(cliente)

    # El invitado no dejó ningún cambio en el historial.
    assert _historial(cliente, HBL_ESTADO_INVITADO) == []


def test_el_invitado_no_ve_los_importes_de_la_provincia(cliente):
    # El importe de las paradas sale de las tarifas, que son del admin. El
    # invitado ve las paradas y sus totales, sin precios ni tipo de parada.
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()
    url = f"/api/manifiestos/{manifiesto_id}/provincia/PROVINCIA-PRUEBA"

    como_admin = cliente.post(url)
    assert como_admin.status_code == 200, como_admin.text
    datos_admin = como_admin.json()
    assert datos_admin["total_importe"] >= 0
    assert datos_admin["paradas"]
    assert "Importe (USD)" in datos_admin["paradas"][0]

    _crear_guest(cliente)
    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)
        como_guest = cliente.post(url)
        assert como_guest.status_code == 200, como_guest.text
        datos_guest = como_guest.json()

        for campo in ("total_importe", "importe_entregadas", "paradas_entregadas"):
            assert campo not in datos_guest, campo
        for parada in datos_guest["paradas"]:
            assert "Importe (USD)" not in parada
            assert "Tipo de parada" not in parada

        # Los totales de carga son los mismos que ve el admin.
        assert datos_guest["total_paradas"] == datos_admin["total_paradas"]
        assert datos_guest["total_hbls"] == datos_admin["total_hbls"]
    finally:
        _borrar_guest(cliente)


def test_el_invitado_baja_el_excel_con_importes_solo_en_el_pie(cliente):
    # El invitado no ve tarifas: descarga el manifiesto con los importes a pagar
    # en el pie de cada hoja, pero sin el tipo ni el importe de cada parada.
    _login(cliente, *ADMIN)
    manifiesto_id = _crear_manifiesto_con_paradas()
    url_provincia = f"/api/manifiestos/exportar-por-id/{manifiesto_id}/PROVINCIA-PRUEBA"
    url_todas = f"/api/manifiestos/exportar-todas-por-id/{manifiesto_id}"

    de_admin = cliente.post(url_provincia)
    assert de_admin.status_code == 200, de_admin.text
    hoja_admin = load_workbook(BytesIO(de_admin.content))["Paradas"]
    assert "Importe (USD)" in [c.value for c in hoja_admin[2]]
    todas_admin = cliente.post(url_todas)
    resumen_admin = pd.read_excel(
        BytesIO(todas_admin.content), sheet_name="Resumen General", header=1
    )
    assert "Total a pagar (USD)" in resumen_admin.columns

    _crear_guest(cliente)
    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)

        de_invitado = cliente.post(url_provincia)
        assert de_invitado.status_code == 200, de_invitado.text
        libro_invitado = load_workbook(BytesIO(de_invitado.content))
        hoja = libro_invitado["Paradas"]
        assert "Importe (USD)" not in [c.value for c in hoja[2]]
        assert "Tipo de parada" not in [c.value for c in hoja[2]]

        # El pie del detalle sí lleva los importes, y los mismos que el admin.
        def pie(libro):
            detalle = libro["PROVINCIA-PRUEBA"]
            return {
                detalle.cell(row=fila, column=1).value: detalle.cell(
                    row=fila, column=4
                ).value
                for fila in range(1, detalle.max_row + 1)
                if isinstance(detalle.cell(row=fila, column=1).value, str)
                and detalle.cell(row=fila, column=1).value.endswith(":")
            }

        pie_admin = pie(load_workbook(BytesIO(de_admin.content)))
        pie_invitado = pie(libro_invitado)
        for etiqueta in (
            "BULTOS CIUDAD:",
            "BULTOS MUNICIPIOS:",
            "TOTAL A PAGAR CIUDAD:",
            "TOTAL A PAGAR MUNICIPIOS:",
            "TOTAL A PAGAR (USD):",
        ):
            assert etiqueta in pie_invitado, etiqueta
            assert pie_invitado[etiqueta] == pie_admin[etiqueta], etiqueta

        # Las filas del detalle son las mismas que las del admin.
        detalle_invitado = pd.read_excel(
            BytesIO(de_invitado.content), sheet_name="PROVINCIA-PRUEBA", header=1
        )
        detalle_admin = pd.read_excel(
            BytesIO(de_admin.content), sheet_name="PROVINCIA-PRUEBA", header=1
        )
        assert list(detalle_invitado["HBL Número"][:3]) == list(
            detalle_admin["HBL Número"][:3]
        )

        todas = cliente.post(url_todas)
        assert todas.status_code == 200, todas.text
        resumen = pd.read_excel(
            BytesIO(todas.content), sheet_name="Resumen General", header=1
        )
        assert "Total a pagar (USD)" not in resumen.columns
        assert "A pagar entregadas (USD)" not in resumen.columns
    finally:
        _borrar_guest(cliente)


HASH_MANIFIESTO_COPIA = "hash-prueba-invitado-copia"


def _duplicar_manifiesto(manifiesto_id: int, hash_archivo: str) -> int:
    """Copia un manifiesto y sus HBL con otro hash, para tener dos."""
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM manifiestos WHERE hash_archivo = %s", (hash_archivo,)
            )
            cursor.execute(
                """
                INSERT INTO manifiestos (
                    nombre_archivo, hash_archivo, fecha_subida, total_filas,
                    total_provincias, total_paradas, total_bultos, resumen_json
                )
                SELECT 'copia.xlsx', %s, fecha_subida, total_filas,
                       total_provincias, total_paradas, total_bultos, resumen_json
                FROM manifiestos WHERE id = %s
                RETURNING id
                """,
                (hash_archivo, manifiesto_id),
            )
            copia_id = cursor.fetchone()[0]
            cursor.execute(
                """
                INSERT INTO hbls (
                    manifiesto_id, hbl, provincia, municipio, direccion,
                    remitente, destinatario, telefono, contenido,
                    bultos, peso, parada, datos_extra
                )
                SELECT %s, hbl, provincia, municipio, direccion, remitente,
                       destinatario, telefono, contenido, bultos, peso, parada,
                       datos_extra
                FROM hbls WHERE manifiesto_id = %s
                """,
                (copia_id, manifiesto_id),
            )
        conn.commit()
        return copia_id
    finally:
        conn.close()


def test_el_invitado_lee_todos_los_manifiestos_y_los_exporta(cliente):
    # El invitado es el intermediario entre el admin y el reparto: por ahora
    # lee todos los manifiestos y todos sus HBL, y los exporta. Lo que no hace
    # es cambiarlos (ver las pruebas de permisos de estado).
    _login(cliente, *ADMIN)
    primero = _crear_manifiesto_con_paradas()
    segundo = _duplicar_manifiesto(primero, HASH_MANIFIESTO_COPIA)
    assert primero != segundo

    _crear_guest(cliente)
    try:
        _login(cliente, USUARIO_GUEST_ACCESO, CLAVE_PRUEBA)

        lista = cliente.get("/api/manifiestos/lista")
        assert lista.status_code == 200, lista.text
        vistos = {m["id"] for m in lista.json()["manifiestos"]}
        assert {primero, segundo} <= vistos

        # También el listado global de HBL, sin decir de qué manifiesto.
        globales = cliente.get("/api/manifiestos/hbls")
        assert globales.status_code == 200, globales.text
        assert globales.json()["total"] > 0

        for manifiesto_id in (primero, segundo):
            ficha = cliente.get(f"/api/manifiestos/{manifiesto_id}")
            assert ficha.status_code == 200, ficha.text

            hbls = cliente.get(
                f"/api/manifiestos/{manifiesto_id}/hbls"
            )
            assert hbls.status_code == 200, hbls.text
            assert hbls.json()["total"] > 0

            provincia = cliente.post(
                f"/api/manifiestos/{manifiesto_id}/provincia/PROVINCIA-PRUEBA"
            )
            assert provincia.status_code == 200, provincia.text

            for url in (
                f"/api/manifiestos/exportar-por-id/{manifiesto_id}/PROVINCIA-PRUEBA",
                f"/api/manifiestos/exportar-todas-por-id/{manifiesto_id}",
            ):
                respuesta = cliente.post(url)
                assert respuesta.status_code == 200, f"{url}: {respuesta.text}"
                assert respuesta.content[:2] == b"PK"
    finally:
        _borrar_guest(cliente)
        # La copia no la conoce la limpieza general: se borra aquí.
        conn = get_db_connection()
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM manifiestos WHERE hash_archivo = %s",
                (HASH_MANIFIESTO_COPIA,),
            )
        conn.commit()
        conn.close()


def _dependencias(depend):
    """Recorre el árbol de dependencias de una ruta y devuelve sus funciones."""
    for sub in depend.dependencies:
        yield sub.call
        yield from _dependencias(sub)


def _rutas_del_api(rutas, prefijo=""):
    """Todas las rutas del API, con su método y sus dependencias.

    FastAPI guarda cada `include_router` en un contenedor, así que hay que
    entrar en él: recorrer `app.routes` a secas solo vería las rutas sueltas.
    """
    from fastapi.routing import APIRoute

    for ruta in rutas:
        if isinstance(ruta, APIRoute):
            yield prefijo + ruta.path, ruta.methods, ruta.dependant
            continue

        candidatos = getattr(ruta, "effective_candidates", None)
        if not candidatos:
            continue
        for contexto in candidatos():
            if getattr(contexto, "effective_candidates", None):
                # Un router dentro de otro: se sigue bajando.
                yield from _rutas_del_api([contexto], prefijo)
            else:
                yield contexto.path, contexto.methods, contexto.dependant


def test_todas_las_rutas_limitan_el_rol():
    """Ninguna ruta del API sale sin comprobar el rol.

    Las públicas y documentadas son solo estas: la raíz, /health, el login y
    el logout (no llevan token por definición) y las páginas que genera
    FastAPI para la documentación. Si alguien añade un endpoint sin
    dependencia, esta prueba lo nombra.
    """
    publicas = {
        "/",
        "/health",
        "/api/auth/login",
        "/api/auth/logout",
        "/openapi.json",
        "/docs",
        "/docs/oauth2-redirect",
        "/redoc",
    }
    # Cualquiera de estas ya limita quién entra; `verificar_lector` vale como
    # mínimo porque al menos exige un token.
    con_rol = {
        rutas_manifiestos.verificar_admin,
        rutas_manifiestos.verificar_lector,
        rutas_manifiestos.verificar_admin_o_guest,
        rutas_manifiestos.verificar_repartidor,
    }

    abiertas = []
    revisadas = 0
    for camino, metodos, dependant in _rutas_del_api(app.routes):
        # El camino puede llevar prefijo repetido si se anida: se compara el
        # final, que es lo que importa aquí.
        if camino in publicas:
            continue
        revisadas += 1
        if not any(llamada in con_rol for llamada in _dependencias(dependant)):
            abiertas.append(f"{','.join(sorted(metodos))} {camino}")

    # Si el recorrido fallase, la lista saldría vacía y la prueba no probaría
    # nada: se exige que vea prácticamente todo el API.
    assert revisadas > 40, f"Solo se revisaron {revisadas} rutas"
    assert abiertas == [], "Rutas sin comprobación de rol: " + ", ".join(abiertas)
