"""
Tarifas por parada.

Cada parada se cobra según esté en la cabecera de la provincia o en otro
municipio. Una provincia sin cabecera, como La Habana, cobra todas sus paradas
al precio de cabecera. El precio no se guarda en la parada: se aplica al
calcularla, con las tarifas que haya en Configuración, así un cambio de precio
vale para todos los manifiestos a la vez.

El pago al repartidor cuenta solo las paradas en estado `Entregada`.
"""
import pandas as pd

from app.core.database import obtener_municipios_cabecera, obtener_precios_parada
from app.services.paradas_service import normalizar_texto

ETIQUETAS_TIPO = {"cabecera": "Cabecera provincial", "municipio": "Municipio"}
ESTADO_ENTREGADA = "Entregada"


def obtener_tarifas() -> dict:
    """Tarifas vigentes: los dos precios y la cabecera de cada provincia."""
    precios = obtener_precios_parada()
    return {
        "precio_cabecera": precios["cabecera"],
        "precio_municipio": precios["municipio"],
        "cabeceras": obtener_municipios_cabecera(),
    }


def cabecera_de_provincia(tarifas: dict, provincia: str) -> str:
    """Municipio que es la cabecera de la provincia; "" si no tiene."""
    clave_provincia = normalizar_texto(provincia)
    return next(
        (
            str(valor).strip()
            for nombre, valor in tarifas["cabeceras"].items()
            if normalizar_texto(nombre) == clave_provincia
        ),
        "",
    )


def tipo_de_parada(tarifas: dict, provincia: str, municipio: str) -> str:
    """\"cabecera\" si la parada está en la cabecera provincial; si no, \"municipio\"."""
    cabecera = cabecera_de_provincia(tarifas, provincia)
    if cabecera and normalizar_texto(cabecera) == normalizar_texto(municipio):
        return "cabecera"
    return "municipio"


def precio_de_parada(
    tarifas: dict, provincia: str, municipio: str
) -> tuple[str, float]:
    """
    Tipo de parada y lo que se paga por ella.

    Una provincia sin cabecera (La Habana) no tiene ningún municipio de
    cabecera: todas sus paradas se cobran al precio de cabecera.
    """
    tipo = tipo_de_parada(tarifas, provincia, municipio)
    sin_cabecera = not cabecera_de_provincia(tarifas, provincia)
    clave = "precio_cabecera" if tipo == "cabecera" or sin_cabecera else "precio_municipio"
    return tipo, round(float(tarifas[clave]), 2)


def aplicar_tarifas(
    paradas: list[dict], provincia: str, tarifas: dict | None = None
) -> list[dict]:
    """Añade a cada parada su `tipo` y su `precio`."""
    tarifas = tarifas or obtener_tarifas()
    for parada in paradas:
        tipo, precio = precio_de_parada(tarifas, provincia, str(parada["municipio"]))
        parada["tipo"] = tipo
        parada["precio"] = precio
    return paradas


def importe_de_paradas(paradas: list[dict]) -> dict:
    """Importe de todas las paradas y de las entregadas (lo que se paga)."""
    entregadas = [p for p in paradas if p.get("estado") == ESTADO_ENTREGADA]
    return {
        "total_importe": round(sum(float(p["precio"]) for p in paradas), 2),
        "paradas_entregadas": len(entregadas),
        "importe_entregadas": round(
            sum(float(p["precio"]) for p in entregadas), 2
        ),
    }


def resumen_con_tarifas(
    resumen: pd.DataFrame, provincia: str, tarifas: dict | None = None
) -> pd.DataFrame:
    """
    Hoja de paradas (`resumen_paradas`) con dos columnas nuevas: el tipo de
    parada y su importe. Cada parada se cobra una vez, así que el importe es
    su precio.
    """
    tarifas = tarifas or obtener_tarifas()
    resumen = resumen.copy()

    tipos, precios = [], []
    for municipio in resumen["Municipio"].tolist():
        tipo, precio = precio_de_parada(tarifas, provincia, str(municipio))
        tipos.append(ETIQUETAS_TIPO[tipo])
        precios.append(precio)

    resumen["Tipo de parada"] = tipos
    resumen["Importe (USD)"] = precios
    return resumen


def _conteo(valor: float):
    """Bultos como entero si no hay fracción; si la hay, con dos decimales."""
    return int(valor) if float(valor).is_integer() else round(float(valor), 2)


def totales_de_resumen(resumen: pd.DataFrame) -> dict:
    """
    Totales de importe de una hoja que ya pasó por `resumen_con_tarifas`.

    Además del total y de lo pagadero, separa las paradas y los bultos de la
    cabecera provincial (la ciudad) del resto de municipios, y el importe de
    cada parte, que es lo que llevan los pies del Excel.
    """
    importes = resumen["Importe (USD)"].tolist() if len(resumen) else []
    estados = resumen["Estado"].tolist() if "Estado" in resumen.columns else [""] * len(importes)
    tipos = (
        resumen["Tipo de parada"].tolist()
        if "Tipo de parada" in resumen.columns
        else [""] * len(importes)
    )
    bultos = (
        pd.to_numeric(resumen["Bultos"], errors="coerce").fillna(0).tolist()
        if "Bultos" in resumen.columns
        else [0] * len(importes)
    )

    totales = importe_de_paradas(
        [
            {"precio": precio, "estado": estado}
            for precio, estado in zip(importes, estados)
        ]
    )

    ciudad = [
        float(precio)
        for precio, tipo in zip(importes, tipos)
        if tipo == ETIQUETAS_TIPO["cabecera"]
    ]
    municipios = [
        float(precio)
        for precio, tipo in zip(importes, tipos)
        if tipo == ETIQUETAS_TIPO["municipio"]
    ]
    bultos_ciudad = [
        float(bulto)
        for bulto, tipo in zip(bultos, tipos)
        if tipo == ETIQUETAS_TIPO["cabecera"]
    ]
    bultos_municipios = [
        float(bulto)
        for bulto, tipo in zip(bultos, tipos)
        if tipo == ETIQUETAS_TIPO["municipio"]
    ]
    totales["paradas_ciudad"] = len(ciudad)
    totales["paradas_municipios"] = len(municipios)
    totales["bultos_ciudad"] = _conteo(sum(bultos_ciudad))
    totales["bultos_municipios"] = _conteo(sum(bultos_municipios))
    totales["importe_ciudad"] = round(sum(ciudad), 2)
    totales["importe_municipios"] = round(sum(municipios), 2)
    return totales
