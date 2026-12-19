"""
Pruebas de la regla de cobro por parada.

Las tarifas se pasan ya cargadas, así que no necesitan PostgreSQL: lo que se
comprueba es que una parada de cabecera provincial cuesta 5 USD, una de
municipio 10 USD y que el pago al repartidor solo cuenta las entregadas.
"""
import os

# config.py exige SECRET_KEY al importarse, igual que el resto de pruebas.
os.environ.setdefault("SECRET_KEY", "clave-solo-para-pruebas")
os.environ.setdefault(
    "DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/manifiesto_test"
)
os.environ.setdefault("SUPABASE_URL", "https://proyecto-de-pruebas.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "clave-solo-para-pruebas")

import pandas as pd  # noqa: E402
import pytest  # noqa: E402
from openpyxl import Workbook  # noqa: E402
from fastapi import HTTPException  # noqa: E402

from app.services.excel_exporter import (  # noqa: E402
    GRIS_PIE,
    VERDE_TOTAL,
    _agregar_totales,
)
from app.services.tarifas_service import (  # noqa: E402
    aplicar_tarifas,
    importe_de_paradas,
    precio_de_parada,
    resumen_con_tarifas,
    totales_de_resumen,
)

TARIFAS = {
    "precio_cabecera": 5.0,
    "precio_municipio": 10.0,
    "cabeceras": {"Ciego de Ávila": "Ciego de Ávila", "Granma": "Bayamo"},
}


def test_una_parada_de_cabecera_cuesta_5_y_una_de_municipio_10():
    assert precio_de_parada(TARIFAS, "Ciego de Ávila", "Ciego de Ávila") == (
        "cabecera",
        5.0,
    )
    assert precio_de_parada(TARIFAS, "Ciego de Ávila", "Morón") == (
        "municipio",
        10.0,
    )

    # Los manifiestos pueden traer la provincia en mayúsculas y sin tildes.
    assert precio_de_parada(TARIFAS, "CIEGO DE AVILA", "MORON") == (
        "municipio",
        10.0,
    )
    assert precio_de_parada(TARIFAS, "GRANMA", "BAYAMO") == ("cabecera", 5.0)


def test_la_habana_es_la_unica_provincia_sin_cabecera():
    # Al arrancar se vacía la cabecera de estas provincias: la lista tiene que
    # ser la misma que la de la semilla.
    from app.core.config import MUNICIPIOS_CABECERA, PROVINCIAS_SIN_CABECERA

    assert PROVINCIAS_SIN_CABECERA == ["La Habana"]
    assert MUNICIPIOS_CABECERA["La Habana"] == ""


def test_no_se_puede_guardar_una_cabecera_para_la_habana():
    # El arranque borra cualquier cabecera de La Habana, así que la petición
    # falla antes de guardar nada en vez de aceptar un valor que se perdería.
    from app.api.routes.tarifas import CabeceraBase, TarifasUpdate, cambiar_tarifas

    datos = TarifasUpdate(
        precio_cabecera=5.0,
        precio_municipio=10.0,
        cabeceras=[CabeceraBase(provincia="La Habana", municipio="Habana Vieja")],
    )

    with pytest.raises(HTTPException) as error:
        cambiar_tarifas(datos)

    assert error.value.status_code == 400
    assert "no tiene cabecera provincial" in error.value.detail
    assert "La Habana" in error.value.detail


def test_la_habana_en_blanco_se_guarda_junto_a_las_demas(monkeypatch):
    # La misma petición con la cabecera de La Habana en blanco sí pasa: lo que
    # se rechaza es escribirle un municipio, no guardar el resto.
    from app.api.routes import tarifas as modulo

    guardado = {}
    monkeypatch.setattr(
        modulo,
        "guardar_precios_parada",
        lambda cabecera, municipio: guardado.update(precios=(cabecera, municipio)),
    )
    monkeypatch.setattr(
        modulo,
        "guardar_municipios_cabecera",
        lambda cabeceras: guardado.update(cabeceras=cabeceras),
    )
    monkeypatch.setattr(
        modulo,
        "obtener_tarifas",
        lambda: {
            "precio_cabecera": 5.0,
            "precio_municipio": 10.0,
            "cabeceras": guardado["cabeceras"],
        },
    )

    modulo.cambiar_tarifas(
        modulo.TarifasUpdate(
            precio_cabecera=5.0,
            precio_municipio=10.0,
            cabeceras=[
                modulo.CabeceraBase(provincia="La Habana", municipio=""),
                modulo.CabeceraBase(provincia="Granma", municipio="Bayamo"),
            ],
        )
    )

    assert guardado["precios"] == (5.0, 10.0)
    assert guardado["cabeceras"] == {"La Habana": "", "Granma": "Bayamo"}


def test_el_arranque_borra_la_cabecera_vieja_solo_de_las_provincias_sin_cabecera():
    # La base vieja tenía "La Habana" guardada como cabecera de La Habana. La
    # corrección del arranque la vacía y no toca ninguna cabecera válida.
    from app.core.database import _quitar_cabecera_a_provincias_sin_cabecera

    llamadas = []

    class CursorFalso:
        rowcount = 1

        def execute(self, sql, params):
            llamadas.append((sql, params))

    assert _quitar_cabecera_a_provincias_sin_cabecera(CursorFalso()) == 1
    assert llamadas == [
        (
            "UPDATE municipios_cabecera SET municipio = '' "
            "WHERE provincia = ANY(%s) AND municipio <> ''",
            (["La Habana"],),
        )
    ]


def test_una_provincia_sin_cabecera_cobra_todas_sus_paradas_al_precio_de_cabecera():
    # La Habana no tiene cabecera provincial: todos sus municipios pagan 5.
    tarifas = {
        **TARIFAS,
        "cabeceras": {**TARIFAS["cabeceras"], "La Habana": ""},
    }

    assert precio_de_parada(tarifas, "La Habana", "Habana Vieja") == (
        "municipio",
        5.0,
    )
    assert precio_de_parada(tarifas, "LA HABANA", "CENTRO HABANA") == (
        "municipio",
        5.0,
    )

    # El resto de provincias sigue con sus dos precios.
    assert precio_de_parada(tarifas, "Ciego de Ávila", "Morón") == (
        "municipio",
        10.0,
    )


def test_el_total_suma_todas_las_paradas_y_el_pago_solo_las_entregadas():
    # Una parada de Ciego de Ávila (5) y dos de Morón (10 cada una).
    paradas = [
        {"municipio": "Ciego de Ávila", "estado": "Entregada"},
        {"municipio": "Morón", "estado": "Pendiente"},
        {"municipio": "Morón", "estado": "Entregada"},
    ]

    aplicar_tarifas(paradas, "Ciego de Ávila", TARIFAS)

    assert [parada["tipo"] for parada in paradas] == [
        "cabecera",
        "municipio",
        "municipio",
    ]
    assert [parada["precio"] for parada in paradas] == [5.0, 10.0, 10.0]
    assert importe_de_paradas(paradas) == {
        "total_importe": 25.0,
        "paradas_entregadas": 2,
        "importe_entregadas": 15.0,
    }


def test_solo_se_paga_lo_entregado_no_lo_pendiente_ni_lo_devuelto():
    paradas = [
        {"municipio": "Morón", "estado": "Mixto"},
        {"municipio": "Morón", "estado": "Devuelto Almacén"},
        {"municipio": "Morón", "estado": "Despachada"},
        {"municipio": "Ciego de Ávila", "estado": "Entregada"},
    ]

    aplicar_tarifas(paradas, "Ciego de Ávila", TARIFAS)

    importes = importe_de_paradas(paradas)
    assert importes["total_importe"] == 35.0
    assert importes["paradas_entregadas"] == 1
    assert importes["importe_entregadas"] == 5.0


def test_el_pie_del_excel_desglosa_ciudad_y_municipios_en_orden():
    # Una parada en la cabecera provincial (5, 3 bultos) y dos en Morón
    # (10 cada una, 4 y 5 bultos).
    resumen = pd.DataFrame(
        [
            {"Municipio": "Ciego de Ávila", "Estado": "Entregada", "Bultos": 3},
            {"Municipio": "Morón", "Estado": "Pendiente", "Bultos": 4},
            {"Municipio": "Morón", "Estado": "Entregada", "Bultos": 5},
        ]
    )
    importes = totales_de_resumen(
        resumen_con_tarifas(resumen, "Ciego de Ávila", TARIFAS)
    )

    assert importes["paradas_ciudad"] == 1
    assert importes["paradas_municipios"] == 2
    assert importes["bultos_ciudad"] == 3
    assert importes["bultos_municipios"] == 9
    assert importes["importe_ciudad"] == 5.0
    assert importes["importe_municipios"] == 20.0

    hoja = Workbook().active
    hoja.append(["HBL", "Bultos"])
    # En el detalle la columna D es la de "M3": seis caracteres, tan corta que
    # el importe en dólares saldría como "#####".
    hoja.column_dimensions["D"].width = 6
    _agregar_totales(hoja, 13, 19, importes)

    etiquetas = [hoja.cell(row=fila, column=1).value for fila in range(3, 13)]
    assert etiquetas == [
        "TOTAL PARADAS PROVINCIA:",
        "TOTAL BULTOS PROVINCIA:",
        "PARADAS CIUDAD:",
        "BULTOS CIUDAD:",
        "PARADAS MUNICIPIOS:",
        "BULTOS MUNICIPIOS:",
        "TOTAL A PAGAR CIUDAD:",
        "TOTAL A PAGAR MUNICIPIOS:",
        "TOTAL A PAGAR (USD):",
        "A PAGAR AL REPARTIDOR (ENTREGADAS, USD):",
    ]
    valores = [hoja.cell(row=fila, column=4).value for fila in range(3, 13)]
    assert valores == [13, 19, 1, 3, 2, 9, 5.0, 20.0, 25.0, 15.0]

    # La etiqueta ocupa A:C y el valor va en D, para que el texto no se corte
    # contra el número en hojas cuya primera columna es estrecha.
    assert "A3:C3" in [str(rango) for rango in hoja.merged_cells.ranges]

    # Sin bloques de color: banda gris en todas las filas y el verde suave solo
    # en la que cierra lo que se cobra.
    assert hoja["A3"].fill.fgColor.rgb == f"00{GRIS_PIE}"
    assert hoja["D11"].fill.fgColor.rgb == f"00{GRIS_PIE}"
    assert hoja["A12"].fill.fgColor.rgb == f"00{VERDE_TOTAL}"
    assert hoja["D12"].fill.fgColor.rgb == f"00{VERDE_TOTAL}"

    # Los importes se leen como moneda, no como un número suelto.
    assert hoja["D9"].number_format == '"$"#,##0.00'
    assert hoja["D10"].number_format == '"$"#,##0.00'
    assert hoja["D11"].number_format == '"$"#,##0.00'
    assert hoja["D12"].number_format == '"$"#,##0.00'
    assert hoja["D3"].number_format != '"$"#,##0.00'
    # Los conteos de bultos no llevan formato de moneda.
    assert hoja["D6"].number_format != '"$"#,##0.00'
    assert hoja["D8"].number_format != '"$"#,##0.00'

    # El pie ensancha la columna del valor para que el importe se lea entero.
    ancho = hoja.column_dimensions["D"].width
    assert ancho >= len(f"${max(valores):,.2f}")
