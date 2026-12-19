"""
Pruebas del cálculo de rutas.

Solo tocan funciones puras (distancias y ordenación), así que no necesitan
PostgreSQL ni el servicio de mapas: lo que se comprueba es que la ruta empieza
por lo más cercano, mejora con 2-opt y deja al final lo que no se pudo ubicar.
"""
import io
import os

import pandas as pd
from openpyxl import load_workbook

# config.py exige SECRET_KEY al importarse, igual que en test_api.py.
os.environ.setdefault("SECRET_KEY", "clave-solo-para-pruebas")
os.environ.setdefault(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/manifiesto_test"
)
os.environ.setdefault("SUPABASE_URL", "https://proyecto-de-pruebas.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "clave-solo-para-pruebas")

from app.services.excel_exporter import (  # noqa: E402
    GRIS_PIE,
    VERDE_TOTAL,
    exportar_ruta_repartidor_excel,
    exportar_rutas_repartidor_excel,
)
from app.services.rutas_service import (  # noqa: E402
    FACTOR_CARRETERA,
    distancia_km,
    haversine_km,
    ordenar_paradas,
    resolver_origen,
)


def _parada(nombre: str, lat, lon) -> dict:
    return {"nombre": nombre, "direccion": nombre, "lat": lat, "lon": lon}


def test_haversine_la_habana_pinar_del_rio():
    # La Habana (23.1136, -82.3666) y Pinar del Río (22.4175, -83.6981) están a
    # unos 160 km en línea recta.
    distancia = haversine_km(23.1136, -82.3666, 22.4175, -83.6981)
    assert 150 <= distancia <= 175


def test_distancia_por_carretera_aplica_el_factor():
    recta = haversine_km(23.0, -82.0, 23.1, -82.1)
    assert distancia_km((23.0, -82.0), (23.1, -82.1)) == recta * FACTOR_CARRETERA


def test_la_ruta_empieza_por_la_parada_mas_cercana():
    origen = (22.4175, -83.6981)
    paradas = [
        _parada("lejos", 22.60, -83.40),
        _parada("cerca", 22.43, -83.69),
        _parada("medio", 22.50, -83.55),
    ]

    resultado = ordenar_paradas(origen, paradas)

    assert [p["nombre"] for p in resultado["orden"]] == ["cerca", "medio", "lejos"]


def test_recorre_las_paradas_en_linea_sin_volver_atras():
    # Cuatro paradas alineadas y desordenadas: la mejor ruta es recorrerlas de
    # oeste a este, sin saltos hacia atrás.
    origen = (22.0, -83.0)
    paradas = [
        _parada("d", 22.0, -82.70),
        _parada("b", 22.0, -82.90),
        _parada("a", 22.0, -82.95),
        _parada("c", 22.0, -82.80),
    ]

    resultado = ordenar_paradas(origen, paradas)
    nombres = [p["nombre"] for p in resultado["orden"]]

    assert nombres == ["a", "b", "c", "d"]
    # Cada parada guarda la distancia recorrida hasta ella, siempre creciente.
    tramos = [p["tramo_km"] for p in resultado["orden"]]
    assert tramos == sorted(tramos)
    assert abs(resultado["distancia_km"] - tramos[-1]) <= 0.2


def test_las_paradas_sin_coordenadas_van_al_final():
    origen = (22.4175, -83.6981)
    paradas = [
        _parada("sin ubicar", None, None),
        _parada("ubicada", 22.43, -83.69),
    ]

    resultado = ordenar_paradas(origen, paradas)

    assert [p["nombre"] for p in resultado["orden"]] == ["ubicada", "sin ubicar"]
    assert resultado["orden"][1]["tramo_km"] is None


def test_sin_coordenadas_no_se_inventa_distancia():
    paradas = [_parada("a", None, None), _parada("b", None, None)]

    resultado = ordenar_paradas((22.0, -83.0), paradas)

    assert [p["nombre"] for p in resultado["orden"]] == ["a", "b"]
    assert resultado["distancia_km"] == 0.0


def test_el_excel_de_la_ruta_respeta_el_orden_de_la_pantalla():
    # La hoja tiene que salir igual que la pantalla: mismo orden, mismas
    # columnas y los kilómetros acumulados de cada parada.
    ruta = {
        "repartidor": "Luis",
        "provincia": "PINAR DEL RIO",
        "paradas": [
            {
                "orden": 1,
                "municipio": "Consolación del Sur",
                "direccion": "Calle 30 #1503",
                "destinatario": "Ana",
                "telefono": "5555",
                "hbls": ["A-1", "A-2"],
                "bultos": 2,
                "peso": 5.0,
                "estado": "Pendiente",
                "tipo": "municipio",
                "precio": 10.0,
                "tramo_km": 18.4,
                "precision": "direccion",
            },
            {
                "orden": 2,
                "municipio": "Pinar del Río",
                "direccion": "Calle Martí 120",
                "destinatario": "Beto",
                "telefono": "",
                "hbls": ["B-1"],
                "bultos": 1,
                "peso": 2.5,
                "estado": "Mixto",
                "tipo": "cabecera",
                "precio": 5.0,
                "tramo_km": None,
                "precision": None,
            },
        ],
        "distancia_km": 18.4,
        "total_paradas": 2,
        "total_bultos": 3,
        "total_peso": 7.5,
        "total_importe": 15.0,
        "paradas_entregadas": 0,
        "importe_entregadas": 0.0,
        "aproximadas": 0,
        "sin_ubicar": 1,
    }

    excel = exportar_ruta_repartidor_excel(ruta)
    tabla = pd.read_excel(io.BytesIO(excel))

    # El repartidor no ve tarifas: ni el tipo ni el importe de cada parada.
    # Los importes solo van en el pie.
    assert list(tabla.columns) == [
        "Parada", "HBLs", "Destinatario", "Dirección", "Municipio", "Teléfono",
        "Bultos", "Peso (Kg)", "Estado", "Km acumulados", "Ubicación",
    ]
    assert "Tipo de parada" not in tabla.columns
    assert "Importe (USD)" not in tabla.columns
    assert list(tabla["Parada"].head(2)) == [1, 2]
    assert list(tabla["Dirección"].head(2)) == ["Calle 30 #1503", "Calle Martí 120"]
    kms = list(tabla["Km acumulados"].head(2))
    assert kms[0] == 18.4
    # Una parada sin ubicar no lleva kilómetros: la celda queda vacía.
    assert pd.isna(kms[1])
    assert list(tabla["Ubicación"].head(2)) == ["Exacta", "Sin ubicar"]


def test_el_excel_de_todas_las_provincias_lleva_una_hoja_por_provincia():
    # El repartidor baja todo lo suyo en un solo archivo: resumen delante y una
    # hoja por provincia, cada una con el formato de la ruta de una sola.
    def ruta(provincia: str, hbl: str, precio: float) -> dict:
        return {
            "repartidor": "Luis",
            "provincia": provincia,
            "municipios": [f"Municipio de {provincia}"],
            "paradas": [
                {
                    "orden": 1,
                    "municipio": f"Municipio de {provincia}",
                    "direccion": "Calle 1 #100",
                    "destinatario": "Cliente",
                    "telefono": "5555",
                    "hbls": [hbl],
                    "bultos": 2,
                    "peso": 3.0,
                    "estado": "Entregada",
                    "tipo": "municipio",
                    "precio": precio,
                    "tramo_km": 8.0,
                    "precision": "direccion",
                }
            ],
            "distancia_km": 8.0,
            "total_paradas": 1,
            "total_bultos": 2,
            "total_peso": 3.0,
            "total_importe": precio,
            "paradas_entregadas": 1,
            "importe_entregadas": precio,
            "aproximadas": 0,
            "sin_ubicar": 0,
        }

    excel = exportar_rutas_repartidor_excel(
        [ruta("PINAR DEL RIO", "A-1", 10.0), ruta("LA HABANA", "B-1", 5.0)]
    )

    libro = load_workbook(io.BytesIO(excel))
    assert libro.sheetnames == [
        "Resumen",
        "Ruta PINAR DEL RIO",
        "Ruta LA HABANA",
    ]

    resumen = pd.read_excel(io.BytesIO(excel), sheet_name="Resumen", nrows=2)
    assert list(resumen["Provincia"]) == ["PINAR DEL RIO", "LA HABANA"]
    assert list(resumen["HBLs"]) == [1, 1]
    assert list(resumen["A pagar entregadas (USD)"]) == [10.0, 5.0]

    hoja = libro["Ruta LA HABANA"]
    assert [c.value for c in hoja[1]][:3] == ["Parada", "HBLs", "Destinatario"]
    assert hoja["B2"].value == "B-1"

    # Un nombre con caracteres que Excel no admite en una hoja no rompe el libro.
    raro = load_workbook(
        io.BytesIO(exportar_rutas_repartidor_excel([ruta("PINAR/DEL RIO", "C-1", 5.0)]))
    )
    assert raro.sheetnames == ["Resumen", "Ruta PINAR_DEL RIO"]


def test_el_pie_de_la_ruta_desglosa_ciudad_y_municipios_en_orden():
    # El pie del repartidor cierra con el mismo desglose que los demás Excel:
    # paradas e importe de la ciudad y de los municipios, y el dinero en USD.
    def parada(orden, municipio, tipo, precio, estado, bultos=1, precision="direccion"):
        return {
            "orden": orden,
            "municipio": municipio,
            "direccion": f"Calle {orden} #100",
            "destinatario": "Cliente",
            "telefono": "5555",
            "hbls": [f"HBL-{orden}"],
            "bultos": bultos,
            "peso": 3.0,
            "estado": estado,
            "tipo": tipo,
            "precio": precio,
            "tramo_km": 10.0 * orden,
            "precision": precision,
        }

    ruta = {
        "repartidor": "Luis",
        "provincia": "PINAR DEL RIO",
        "paradas": [
            parada(1, "Pinar del Río", "cabecera", 5.0, "Entregada", bultos=2),
            parada(2, "Consolación del Sur", "municipio", 10.0, "Pendiente"),
            parada(3, "Consolación del Sur", "municipio", 10.0, "Pendiente"),
        ],
        "distancia_km": 30.0,
        "total_paradas": 3,
        "total_bultos": 4,
        "total_peso": 9.0,
        "total_importe": 25.0,
        "paradas_entregadas": 1,
        "importe_entregadas": 5.0,
        "aproximadas": 0,
        "sin_ubicar": 0,
    }

    excel = exportar_ruta_repartidor_excel(ruta)
    hoja = load_workbook(io.BytesIO(excel))["Ruta Luis"]

    # La etiqueta va en A (fusionada con B y C para que no se corte) y el valor
    # en D, no en B: la columna de la parada mide siete caracteres.
    pie = {}
    for fila in range(1, hoja.max_row + 1):
        etiqueta = hoja.cell(row=fila, column=1).value
        valor = hoja.cell(row=fila, column=4).value
        if isinstance(etiqueta, str) and etiqueta.endswith(":") and valor is not None:
            pie[etiqueta] = (fila, hoja.cell(row=fila, column=4))

    orden = [
        "TOTAL PARADAS:",
        "PARADAS CIUDAD:",
        "PARADAS MUNICIPIOS:",
        "BULTOS CIUDAD:",
        "BULTOS MUNICIPIOS:",
        "TOTAL BULTOS:",
        "TOTAL A PAGAR CIUDAD:",
        "TOTAL A PAGAR MUNICIPIOS:",
        "TOTAL DE LAS PARADAS (USD):",
        "A PAGAR AL REPARTIDOR (ENTREGADAS, USD):",
    ]
    filas = [pie[etiqueta][0] for etiqueta in orden]
    assert filas == sorted(filas)

    assert pie["TOTAL PARADAS:"][1].value == 3
    assert pie["PARADAS CIUDAD:"][1].value == 1
    assert pie["PARADAS MUNICIPIOS:"][1].value == 2
    assert pie["BULTOS CIUDAD:"][1].value == 2
    assert pie["BULTOS MUNICIPIOS:"][1].value == 2
    assert pie["TOTAL BULTOS:"][1].value == 4
    assert pie["TOTAL A PAGAR CIUDAD:"][1].value == 5.0
    assert pie["TOTAL A PAGAR MUNICIPIOS:"][1].value == 20.0
    assert pie["TOTAL DE LAS PARADAS (USD):"][1].value == 25.0
    assert pie["A PAGAR AL REPARTIDOR (ENTREGADAS, USD):"][1].value == 5.0

    # El dinero lleva formato de moneda; los conteos, no.
    for etiqueta in orden[6:]:
        assert pie[etiqueta][1].number_format == '"$"#,##0.00'
    for etiqueta in ("PARADAS CIUDAD:", "BULTOS CIUDAD:", "BULTOS MUNICIPIOS:"):
        assert pie[etiqueta][1].number_format == "General"

    # Sin bloques de color: banda gris en todas las filas y el verde suave solo
    # en la que cierra lo que se cobra.
    assert pie["PARADAS CIUDAD:"][1].fill.fgColor.rgb == f"00{GRIS_PIE}"
    assert pie["TOTAL DE LAS PARADAS (USD):"][1].fill.fgColor.rgb == f"00{GRIS_PIE}"
    pago = pie["A PAGAR AL REPARTIDOR (ENTREGADAS, USD):"]
    assert pago[1].fill.fgColor.rgb == f"00{VERDE_TOTAL}"
    assert pago[1].font.color.rgb == "0014532D"

    # La etiqueta ocupa A:C para que el valor no la tape al imprimir.
    etiqueta_pago = f"A{pago[0]}:C{pago[0]}"
    assert etiqueta_pago in [str(rango) for rango in hoja.merged_cells.ranges]


def test_el_excel_de_la_ruta_lleva_todos_los_estados(monkeypatch):
    # El filtro de cerradas es para trabajar en pantalla. Al exportar, la hoja
    # tiene que traer todas las paradas y todos los HBL, entregadas incluidas,
    # o el pie se contradice (menos paradas que entregas y menos dinero que el
    # que se paga al repartidor).
    from app.api.routes import rutas as rutas_api

    pedidas = []

    def parada(orden, municipio, tipo, precio, estado):
        return {
            "orden": orden,
            "municipio": municipio,
            "direccion": f"Calle {orden} #100",
            "destinatario": "Cliente",
            "telefono": "5555",
            "hbls": [f"HBL-{orden}"],
            "bultos": 1,
            "peso": 2.0,
            "estado": estado,
            "tipo": tipo,
            "precio": precio,
            "tramo_km": 5.0,
            "precision": "direccion",
        }

    def ruta_completa(manifiesto_id, nombre, provincia, solo_pendientes):
        pedidas.append(solo_pendientes)
        return {
            "repartidor": nombre,
            "provincia": provincia,
            "paradas": [
                parada(1, "Pinar del Río", "cabecera", 5.0, "Entregada"),
                parada(2, "Consolación del Sur", "municipio", 10.0, "Pendiente"),
                parada(3, "Consolación del Sur", "municipio", 10.0, "Devuelto Almacén"),
            ],
            "distancia_km": 20.0,
            "total_paradas": 3,
            "total_bultos": 3,
            "total_peso": 6.0,
            "total_importe": 25.0,
            "paradas_entregadas": 1,
            "importe_entregadas": 5.0,
            "aproximadas": 0,
            "sin_ubicar": 0,
        }

    monkeypatch.setattr(rutas_api, "_ruta_calculada", ruta_completa)
    monkeypatch.setattr(
        rutas_api, "_nombre_de_manifiesto", lambda _id: "Manifiesto_7"
    )
    # La sesión se pasa explícita: se llama a la función sin pasar por FastAPI.
    respuesta = rutas_api.exportar_ruta_de_repartidor(
        7, "Luis", "PINAR DEL RIO", payload={"role": "admin", "sub": "admin"}
    )

    # Se pide la ruta entera, sin el filtro de pendientes.
    assert pedidas == [False]

    hoja = load_workbook(io.BytesIO(respuesta.body))["Ruta Luis"]
    # La fila 1 lleva el manifiesto; la cabecera de la tabla va en la 2.
    assert hoja["A1"].value == "Manifiesto_7"
    filas = [
        fila
        for fila in hoja.iter_rows(min_row=3, values_only=True)
        if isinstance(fila[0], int)
    ]
    assert [fila[0] for fila in filas] == [1, 2, 3]
    # Se busca por el nombre de la columna: el orden de la hoja puede cambiar.
    columnas = [celda.value for celda in hoja[2]]
    assert [fila[columnas.index("Estado")] for fila in filas] == [
        "Entregada",
        "Pendiente",
        "Devuelto Almacén",
    ]
    assert [fila[columnas.index("HBLs")] for fila in filas] == [
        "HBL-1", "HBL-2", "HBL-3",
    ]


def test_la_base_del_repartidor_manda_sobre_la_cabecera():
    origen = resolver_origen(
        {
            "id": 3,
            "nombre": "Almacén Central",
            "direccion": "Calle Martí 120",
            "lat": 22.41,
            "lon": -83.69,
        },
        (22.31, -83.94),
    )

    assert origen["tipo"] == "base"
    assert origen["etiqueta"] == "Almacén Central"
    assert origen["punto_id"] == 3
    assert (origen["lat"], origen["lon"]) == (22.41, -83.69)


def test_sin_base_se_usa_la_cabecera_y_sin_nada_la_primera_parada():
    cabecera = resolver_origen(None, (22.31, -83.94))
    assert cabecera["tipo"] == "cabecera"
    assert cabecera["etiqueta"] == "Cabecera provincial"
    assert (cabecera["lat"], cabecera["lon"]) == (22.31, -83.94)

    sin_nada = resolver_origen(None, None)
    assert sin_nada["tipo"] == "primera_parada"
    assert sin_nada["lat"] is None
    assert sin_nada["lon"] is None


def test_la_correccion_a_mano_manda_sobre_la_cache():
    from app.services.rutas_service import aplicar_ubicacion

    parada = {"direccion": "Calle del manifiesto", "municipio": "Pinar del Río"}

    aplicar_ubicacion(
        parada,
        {"lat": 22.0, "lon": -83.0, "precision": "municipio"},
        {"direccion": "Calle corregida 123", "lat": 22.41, "lon": -83.69},
    )

    assert parada["lat"] == 22.41
    assert parada["lon"] == -83.69
    assert parada["precision"] == "manual"
    assert parada["direccion"] == "Calle corregida 123"


def test_la_busqueda_del_punto_de_salida_devuelve_varios_candidatos(monkeypatch):
    # El operador elige entre varios lugares, no se guarda el primero a ciegas.
    from app.services import geocoding_service

    consultas = []

    def falso(cliente, consulta, limite=5):
        consultas.append(consulta)
        return [
            {"lat": 22.41, "lon": -83.69, "etiqueta": "Calle Martí 120", "aproximado": False},
            {"lat": 22.42, "lon": -83.70, "etiqueta": "Almacén de la esquina", "aproximado": False},
        ]

    monkeypatch.setattr(geocoding_service, "buscar_lugares", falso)

    resultados, respaldo = geocoding_service.buscar_candidatos(
        "Calle Martí 120", "", "PINAR DEL RIO"
    )

    assert respaldo is False
    assert [lugar["etiqueta"] for lugar in resultados] == [
        "Calle Martí 120",
        "Almacén de la esquina",
    ]
    assert consultas == ["Calle Martí 120, PINAR DEL RIO, Cuba"]


def test_si_la_direccion_no_aparece_se_busca_el_municipio(monkeypatch):
    from app.services import geocoding_service

    monkeypatch.setattr(geocoding_service, "PAUSA_ENTRE_CONSULTAS", 0)

    consultas = []

    def falso(cliente, consulta, limite=5):
        consultas.append(consulta)
        if consulta == "San Antonio de los Baños, Cuba":
            return [
                {
                    "lat": 22.8889,
                    "lon": -82.5045,
                    "etiqueta": "San Antonio de los Baños, Artemisa, Cuba",
                    "aproximado": True,
                }
            ]
        return []

    monkeypatch.setattr(geocoding_service, "buscar_lugares", falso)

    resultados, respaldo = geocoding_service.buscar_candidatos(
        "San Antonio de los Baños", "", "LA HABANA"
    )

    # Con la provincia equivocada no hay dirección; se reintenta sin ella y el
    # municipio vuelve marcado como aproximado.
    assert consultas == [
        "San Antonio de los Baños, LA HABANA, Cuba",
        "San Antonio de los Baños, Cuba",
    ]
    assert respaldo is True
    assert len(resultados) == 1
    assert resultados[0]["aproximado"] is True
    assert (resultados[0]["lat"], resultados[0]["lon"]) == (22.8889, -82.5045)


def test_los_lugares_marcan_aproximado_el_centro_del_municipio(monkeypatch):
    from app.services import geocoding_service

    monkeypatch.setattr(
        geocoding_service,
        "_pedir",
        lambda cliente, parametros: [
            {
                "lat": "22.8889379",
                "lon": "-82.5045048",
                "display_name": "San Antonio de los Baños, Artemisa, 32500, Cuba",
                "addresstype": "municipality",
            },
            {
                "lat": "22.8889379",
                "lon": "-82.5045048",
                "display_name": "Duplicado",
                "addresstype": "municipality",
            },
            {
                # Mismo municipio con otro centroide: también es un duplicado.
                "lat": "22.89181",
                "lon": "-82.50344",
                "display_name": "San Antonio de los Baños, Artemisa, 32500, Cuba",
                "addresstype": "municipality",
            },
            {
                "lat": "22.89",
                "lon": "-82.50",
                "display_name": "Calle Martí 120, San Antonio de los Baños",
                "addresstype": "house",
            },
        ],
    )

    resultados = geocoding_service.buscar_lugares(None, "San Antonio de los Baños, Cuba")

    # Se descartan el punto repetido y el segundo centroide del mismo municipio.
    assert len(resultados) == 2
    assert resultados[0]["aproximado"] is True
    assert (
        resultados[0]["etiqueta"]
        == "San Antonio de los Baños, Artemisa, 32500, Cuba"
    )
    assert resultados[1]["aproximado"] is False


def test_avisa_cuando_el_lugar_elegido_queda_en_otra_provincia(monkeypatch):
    # Una calle homónima en otra provincia no debe colarse como resultado
    # exacto sin avisar: cada lugar lleva su provincia y si coincide o no.
    from app.services import geocoding_service

    monkeypatch.setattr(
        geocoding_service,
        "_pedir",
        lambda cliente, parametros: [
            {
                # Carretera de La Habana sin `state`: la provincia sale de `city`.
                "lat": "23.041",
                "lon": "-82.4772",
                "display_name": (
                    "Novia del Mediodía a San Antonio de los Baños, Autopista La "
                    "Habana - Pinar del Río, Arroyo Arenas, La Lisa, La Habana, "
                    "13600, Cuba"
                ),
                "addresstype": "highway",
                "address": {"city": "La Habana", "country": "Cuba"},
            },
            {
                "lat": "22.8889",
                "lon": "-82.5045",
                "display_name": "San Antonio de los Baños, Artemisa, Cuba",
                "addresstype": "municipality",
                "address": {"state": "Artemisa", "country": "Cuba"},
            },
            {
                # Sin `address`: la provincia se busca en el nombre completo.
                "lat": "22.89",
                "lon": "-82.50",
                "display_name": "Calle Real 12, Artemisa, Cuba",
                "addresstype": "road",
            },
            {
                "lat": "22.9",
                "lon": "-82.51",
                "display_name": "Lugar sin provincia",
                "addresstype": "road",
            },
        ],
    )

    resultados, _ = geocoding_service.buscar_candidatos(
        "San Antonio de los Baños", "", "ARTEMISA"
    )

    assert [lugar["provincia"] for lugar in resultados] == [
        "La Habana",
        "Artemisa",
        "Artemisa",
        None,
    ]
    assert resultados[0]["misma_provincia"] is False
    assert resultados[1]["misma_provincia"] is True
    assert resultados[2]["misma_provincia"] is True
    # Sin provincia en el mapa no se puede afirmar nada: no se avisa.
    assert resultados[3]["misma_provincia"] is None


def test_sin_correccion_manda_la_cache_y_sin_nada_queda_sin_ubicar():
    from app.services.rutas_service import aplicar_ubicacion

    con_cache = {"direccion": "Calle 1", "municipio": "Pinar del Río"}
    aplicar_ubicacion(con_cache, {"lat": 22.0, "lon": -83.0, "precision": "municipio"}, None)
    assert (con_cache["lat"], con_cache["lon"]) == (22.0, -83.0)
    assert con_cache["precision"] == "municipio"
    assert con_cache["direccion"] == "Calle 1"

    sin_nada = {"direccion": "Calle 2", "municipio": "Pinar del Río"}
    aplicar_ubicacion(sin_nada, None, None)
    assert sin_nada["lat"] is None
    assert sin_nada["precision"] is None
