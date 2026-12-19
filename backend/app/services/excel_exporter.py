"""
Servicio para generar archivos Excel (exportaciones).
"""
from io import BytesIO

import re
import pandas as pd
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties

from app.core.config import (
    COL_HBL, COL_BULTOS, COL_DIRECCION, COL_PROVINCIA, COL_MUNICIPIO,
    COL_PARADAS,
)
from app.services.paradas_service import preparar_salida, resumen_paradas
from app.services.tarifas_service import (
    ETIQUETAS_TIPO,
    resumen_con_tarifas,
    totales_de_resumen,
)


# ============================================================
# UTILIDADES DE FORMATO
# ============================================================
def _formatear_hoja(writer, sheet_name, fila_cabecera=1):
    """Aplica formato de encabezado y ancho de columnas a una hoja.

    Deja fijas las filas de arriba (el manifiesto y la cabecera) al hacer
    scroll hacia abajo.
    """
    wb = writer.book
    ws = wb[sheet_name]
    ws.freeze_panes = f"A{fila_cabecera + 1}"
    for cell in ws[fila_cabecera]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="305496")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for col_idx, col in enumerate(
        ws.iter_cols(min_row=fila_cabecera, max_row=fila_cabecera), start=1
    ):
        max_len = max((len(str(c.value)) for c in col if c.value), default=10)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 4, 45)


# Formato de moneda: los importes se leen como dólares, no como un número suelto.
MONEDA_USD = '"$"#,##0.00'

# El pie va sin bloques de color: una banda gris muy clara para las etiquetas y
# el importe, y un verde suave solo en la fila que cierra lo que se cobra.
GRIS_PIE = "F2F2F2"
VERDE_TOTAL = "E6F4EA"
TINTA = "333333"
TINTA_TOTAL = "14532D"

# Fila donde va el nombre del manifiesto, encima de la cabecera de la tabla.
FILA_TITULO = 1


def _titulo_de_hoja(hoja, manifiesto):
    """Escribe el nombre del manifiesto en la primera fila de la hoja.

    Devuelve la fila donde empieza la cabecera de la tabla: la 2 si hay título
    y la 1 si la hoja no lleva manifiesto.
    """
    if not manifiesto:
        return FILA_TITULO
    celda = hoja.cell(row=FILA_TITULO, column=1, value=manifiesto)
    celda.font = Font(bold=True, size=12, color=TINTA)
    celda.alignment = Alignment(horizontal="left", vertical="center")
    return FILA_TITULO + 1


def _escribir_tabla(writer, tabla, nombre_hoja, manifiesto=None):
    """Escribe una tabla con el manifiesto encima y formatea la cabecera.

    Devuelve la hoja y la fila de la cabecera de la tabla.
    """
    tabla.to_excel(
        writer,
        sheet_name=nombre_hoja,
        index=False,
        startrow=FILA_TITULO if manifiesto else 0,
    )
    hoja = writer.book[nombre_hoja]
    cabecera = _titulo_de_hoja(hoja, manifiesto)
    _formatear_hoja(writer, nombre_hoja, fila_cabecera=cabecera)
    return hoja, cabecera


def _ancho_para_el_valor(filas) -> int:
    """
    Caracteres que necesita la columna del valor para que el importe se vea.

    Excel pinta ``#####`` cuando el número no cabe en el ancho de su columna, y
    en las hojas de detalle la columna D es la de ``M3``: seis caracteres, que
    se comen los enteros pero no un importe con separador de miles y centavos.
    """
    necesarios = [
        len(f"${valor:,.2f}") + 3  # el hueco de la negrita y el borde
        for _, valor, moneda, _ in filas
        if moneda and isinstance(valor, (int, float))
    ]
    return max(necesarios, default=0)


def _escribir_pie(hoja, filas, fila_inicial):
    """
    Escribe el pie de totales: etiqueta a la izquierda y valor a la derecha.

    La etiqueta ocupa A:C porque la primera columna de estas hojas es la de la
    parada y es corta: si se escribe sola, el texto se corta contra el número.
    El valor va en D, alineado a la derecha y con formato de moneda cuando toca.
    Todas las filas comparten una banda gris; la que cierra el total (`cierre`)
    lleva un verde suave, para que el pie no parezca un semáforo.

    Cada fila es una tupla (etiqueta, valor, moneda, cierre).
    """
    for indice, (etiqueta, valor, moneda, cierre) in enumerate(filas):
        fila = fila_inicial + indice
        relleno = PatternFill(
            "solid", fgColor=VERDE_TOTAL if cierre else GRIS_PIE
        )
        hoja.merge_cells(
            start_row=fila, start_column=1, end_row=fila, end_column=3
        )
        texto = hoja.cell(row=fila, column=1, value=etiqueta)
        texto.font = Font(bold=True, color=TINTA_TOTAL if cierre else TINTA)
        texto.alignment = Alignment(horizontal="left", vertical="center")
        numero = hoja.cell(row=fila, column=4, value=valor)
        numero.font = Font(bold=True, color=TINTA_TOTAL if cierre else TINTA)
        numero.alignment = Alignment(
            horizontal="left" if isinstance(valor, str) else "right",
            vertical="center",
        )
        if moneda:
            numero.number_format = MONEDA_USD
        # El relleno de la etiqueta cubre lo fusionado; el del valor, su celda.
        texto.fill = relleno
        numero.fill = relleno

    # Se ensancha solo la columna del valor, y solo si el pie lleva importes:
    # así el número se lee entero sin tocar el ancho de la tabla.
    ancho = _ancho_para_el_valor(filas)
    if ancho:
        columna = hoja.column_dimensions[get_column_letter(4)]
        columna.width = max(columna.width or 0, ancho)


def _agregar_totales(ws, total_paradas, total_bultos, importes=None):
    """
    Añade las filas de totales al pie de una hoja, en este orden: totales de la
    provincia (bultos y paradas), bultos de la ciudad y de los municipios,
    paradas de la ciudad y de los municipios, y totales a pagar. `importes`
    lleva lo que se paga por las paradas (todas y solo las entregadas), si la
    hoja tiene tarifas. El importe va en dólares.
    """
    filas = [
        ("TOTAL BULTOS PROVINCIA:", total_bultos, False, False),
        ("TOTAL PARADAS PROVINCIA:", total_paradas, False, False),
    ]

    if importes:
        filas += [
            ("BULTOS CIUDAD:", importes["bultos_ciudad"], False, False),
            (
                "BULTOS MUNICIPIOS:",
                importes["bultos_municipios"],
                False,
                False,
            ),
            ("PARADAS CIUDAD:", importes["paradas_ciudad"], False, False),
            ("PARADAS MUNICIPIOS:", importes["paradas_municipios"], False, False),
            ("TOTAL A PAGAR CIUDAD:", importes["importe_ciudad"], True, False),
            (
                "TOTAL A PAGAR MUNICIPIOS:",
                importes["importe_municipios"],
                True,
                False,
            ),
            ("TOTAL A PAGAR (USD):", importes["total_importe"], True, False),
            (
                "A PAGAR AL REPARTIDOR (ENTREGADAS, USD):",
                importes["importe_entregadas"],
                True,
                True,
            ),
        ]

    _escribir_pie(ws, filas, ws.max_row + 2)


def _moneda_en_columna(ws, nombre="Importe (USD)", fila_cabecera=1):
    """Da formato de moneda (USD) a una columna de importes, si la hoja la tiene."""
    for celda in ws[fila_cabecera]:
        if celda.value != nombre:
            continue
        for fila in ws.iter_rows(
            min_row=fila_cabecera + 1, min_col=celda.column, max_col=celda.column
        ):
            for c in fila:
                if isinstance(c.value, (int, float)):
                    c.number_format = MONEDA_USD
        return


# ============================================================
# EXPORTAR PROVINCIA (manifiesto completo)
# ============================================================
def exportar_provincia_excel(
    df_prov: pd.DataFrame,
    tarifas: dict | None = None,
    con_importes: bool = True,
    con_tarifas: bool = True,
    manifiesto: str | None = None,
) -> bytes:
    """
    Genera un Excel con el detalle de la provincia + hoja de Paradas + totales.
    Retorna los bytes del archivo. La hoja de Paradas lleva el tipo de cada
    parada y su importe, y el pie el total a pagar.

    `con_importes` añade los importes al pie. `con_tarifas` añade además el tipo
    y el importe de cada parada en la hoja de Paradas: el invitado no los ve,
    solo los totales del pie.
    """
    output = BytesIO()
    detalle = preparar_salida(df_prov).reset_index(drop=True)
    total_paradas = int(df_prov[COL_PARADAS].sum())
    total_bultos = int(df_prov[COL_BULTOS].sum())

    # Nombre de hoja seguro
    provincia = str(df_prov[COL_PROVINCIA].iloc[0])
    nombre_detalle = provincia[:31]
    nombre_resumen = "Paradas"
    resumen = resumen_paradas(df_prov)
    importes = None
    if con_importes or con_tarifas:
        con_precios = resumen_con_tarifas(resumen, provincia, tarifas)
        if con_tarifas:
            resumen = con_precios
        if con_importes:
            importes = totales_de_resumen(con_precios)

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        # --- Hoja 1: Detalle ---
        hoja, _ = _escribir_tabla(writer, detalle, nombre_detalle, manifiesto)
        _agregar_totales(hoja, total_paradas, total_bultos, importes)

        # --- Hoja 2: Paradas (resumen) ---
        hoja_resumen, cabecera = _escribir_tabla(
            writer, resumen, nombre_resumen, manifiesto
        )
        _moneda_en_columna(hoja_resumen, fila_cabecera=cabecera)

    output.seek(0)
    return output.getvalue()


# ============================================================
# EXPORTAR HOJA DE RUTA (simplificada para el repartidor)
# ============================================================
def exportar_hoja_ruta_excel(
    df: pd.DataFrame,
    tarifas: dict | None = None,
    manifiesto: str | None = None,
) -> bytes:
    """
    Genera la hoja de ruta para el repartidor.
    Columnas: Parada | HBL | Remitente | Destinatario | Dirección | Municipio
             | Provincia | Teléfono | Bultos | Contenido | Estado
    """
    output = BytesIO()

    COL_REMITENTE = "Nombre y Apellidos del REMITENTE:"
    COL_DESTINATARIO = "Nombre y Apellidos del DESTINATARIO:"
    COL_TELEFONO = "Teléfono del DESTINATARIO"
    COL_CONTENIDO = "Contenido del paquete (Descripción)"

    df_ord = df.sort_values([COL_MUNICIPIO, "_grupo_id", COL_HBL], kind="stable").copy()

    # Renumerar paradas secuencialmente
    mapa = {}
    contador = 0
    nuevas = []
    for gid in df_ord["_grupo_id"]:
        if gid not in mapa:
            contador += 1
            mapa[gid] = contador
        nuevas.append(mapa[gid])
    df_ord["Parada"] = nuevas

    columnas = [
        "Parada", COL_HBL, COL_REMITENTE, COL_DESTINATARIO,
        COL_DIRECCION, COL_MUNICIPIO, COL_PROVINCIA,
        COL_TELEFONO, COL_BULTOS, COL_CONTENIDO, "Estado",
    ]
    for c in columnas:
        if c not in df_ord.columns:
            df_ord[c] = ""

    df_salida = df_ord[columnas].reset_index(drop=True)

    total_paradas = df_ord["Parada"].nunique()
    total_bultos = int(pd.to_numeric(df_ord[COL_BULTOS], errors="coerce").fillna(0).sum())

    provincia = str(df[COL_PROVINCIA].iloc[0])
    nombre_hoja = f"Ruta {provincia}"[:31]
    resumen = resumen_con_tarifas(resumen_paradas(df), provincia, tarifas)
    importes = totales_de_resumen(resumen)

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        hoja, _ = _escribir_tabla(writer, df_salida, nombre_hoja, manifiesto)
        _agregar_totales(hoja, total_paradas, total_bultos, importes)

        # Hoja 2: Paradas (resumen)
        hoja_resumen, cabecera = _escribir_tabla(
            writer, resumen, "Paradas", manifiesto
        )
        _moneda_en_columna(hoja_resumen, fila_cabecera=cabecera)

    output.seek(0)
    return output.getvalue()


# ============================================================
# EXPORTAR TODAS LAS PROVINCIAS (Excel masivo)
# ============================================================
def exportar_todas_provincias_excel(
    df: pd.DataFrame,
    provincias: list,
    tarifas: dict | None = None,
    con_importes: bool = True,
    con_tarifas: bool = True,
    manifiesto: str | None = None,
) -> bytes:
    """
    Genera un Excel con una hoja por provincia + hoja Resumen General, con el
    total a pagar de cada provincia y el del manifiesto.

    `con_importes` añade los importes al pie de cada provincia. `con_tarifas`
    añade además los importes a la hoja Resumen General: el invitado y el
    repartidor no ven tarifas ni importes por provincia, solo el pie.
    """
    output = BytesIO()
    resumen_general = []

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        for prov in provincias:
            df_p = df[df[COL_PROVINCIA] == prov].copy()
            if len(df_p) == 0:
                continue

            detalle = preparar_salida(df_p).reset_index(drop=True)
            total_p = int(df_p[COL_PARADAS].sum())
            total_b = int(df_p[COL_BULTOS].sum())
            importes = (
                totales_de_resumen(
                    resumen_con_tarifas(resumen_paradas(df_p), str(prov), tarifas)
                )
                if con_importes
                else None
            )

            nombre_hoja = str(prov)[:31]
            hoja, _ = _escribir_tabla(writer, detalle, nombre_hoja, manifiesto)
            _agregar_totales(hoja, total_p, total_b, importes)

            fila_resumen = {
                "Provincia": prov,
                "Total HBLs": len(df_p),
                "Total Bultos": total_b,
                "Total Paradas": total_p,
            }
            if importes and con_tarifas:
                fila_resumen["Total a pagar (USD)"] = importes["total_importe"]
                fila_resumen["A pagar entregadas (USD)"] = importes[
                    "importe_entregadas"
                ]
            resumen_general.append(fila_resumen)

        # Hoja Resumen General al final
        df_resumen = pd.DataFrame(resumen_general)
        hoja_resumen, _ = _escribir_tabla(
            writer, df_resumen, "Resumen General", manifiesto
        )

        if len(df_resumen):
            fila_total = hoja_resumen.max_row + 2
            hoja_resumen.cell(
                row=fila_total, column=1, value="TOTAL MANIFIESTO:"
            ).font = Font(bold=True)
            totales = [
                (2, df_resumen["Total HBLs"].sum()),
                (3, df_resumen["Total Bultos"].sum()),
                (4, df_resumen["Total Paradas"].sum()),
            ]
            if "Total a pagar (USD)" in df_resumen.columns:
                totales += [
                    (5, round(df_resumen["Total a pagar (USD)"].sum(), 2)),
                    (6, round(df_resumen["A pagar entregadas (USD)"].sum(), 2)),
                ]
            for columna, valor in totales:
                celda = hoja_resumen.cell(row=fila_total, column=columna, value=valor)
                celda.font = Font(bold=True, color=TINTA_TOTAL)
                celda.fill = PatternFill("solid", fgColor=VERDE_TOTAL)
                celda.alignment = Alignment(horizontal="left")

    output.seek(0)
    return output.getvalue()

# ============================================================
# EXPORTAR POR MUNICIPIOS (una hoja por municipio)
# ============================================================
def exportar_por_municipios_excel(
    df_prov: pd.DataFrame,
    tarifas: dict | None = None,
    manifiesto: str | None = None,
) -> bytes:
    """
    Genera un Excel con:
    - Una hoja "Resumen General" (tabla de todos los municipios)
    - Una hoja por cada municipio, ordenadas alfabéticamente
    """
    output = BytesIO()

    provincia = str(df_prov[COL_PROVINCIA].iloc[0])
    municipios = sorted(df_prov[COL_MUNICIPIO].dropna().unique().tolist())

    resumen = []

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        # 1. Reservar la primera hoja para "Resumen General" (se llenará al final)
        df_temp = pd.DataFrame({"Aviso": ["Pendiente"]})
        df_temp.to_excel(
            writer,
            sheet_name="Resumen General",
            index=False,
            startrow=FILA_TITULO if manifiesto else 0,
        )

        # 2. Generar una hoja por municipio
        for muni in municipios:
            df_m = df_prov[df_prov[COL_MUNICIPIO] == muni].copy()

            if len(df_m) == 0:
                continue

            detalle = preparar_salida(df_m).reset_index(drop=True)
            total_p = int(df_m[COL_PARADAS].sum())
            total_b = int(df_m[COL_BULTOS].sum())
            importes = totales_de_resumen(
                resumen_con_tarifas(resumen_paradas(df_m), provincia, tarifas)
            )

            # Nombre de hoja seguro para Excel
            nombre_hoja = re.sub(r"[\\/*?:\[\]]", "_", str(muni))[:31]

            hoja, _ = _escribir_tabla(writer, detalle, nombre_hoja, manifiesto)
            _agregar_totales(hoja, total_p, total_b, importes)

            # Totales para el resumen general
            peso_total = 0
            if "Peso (Kg)" in df_m.columns:
                peso_total = pd.to_numeric(df_m["Peso (Kg)"], errors="coerce").fillna(0).sum()

            resumen.append({
                "Municipio": muni,
                "Total HBLs": len(df_m),
                "Total Bultos": total_b,
                "Total Paradas": total_p,
                "Peso Total (Kg)": round(float(peso_total), 2),
                "Total a pagar (USD)": importes["total_importe"],
                "A pagar entregadas (USD)": importes["importe_entregadas"],
            })

        # 3. Llenar la hoja "Resumen General"
        wb = writer.book
        ws = wb["Resumen General"]

        # Limpiar el contenido temporal
        for row in ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=ws.max_column):
            for cell in row:
                cell.value = None

        cabecera = _titulo_de_hoja(ws, manifiesto)
        ws.freeze_panes = f"A{cabecera + 1}"

        # Escribir encabezados
        headers = [
            "Municipio", "Total HBLs", "Total Bultos", "Total Paradas",
            "Peso Total (Kg)", "Total a pagar (USD)",
            "A pagar entregadas (USD)",
        ]
        for j, h in enumerate(headers, start=1):
            cell = ws.cell(row=cabecera, column=j, value=h)
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="305496")
            cell.alignment = Alignment(horizontal="center", vertical="center")

        # Escribir datos
        for i, fila in enumerate(resumen, start=cabecera + 1):
            for j, h in enumerate(headers, start=1):
                ws.cell(row=i, column=j, value=fila[h])

        # Ancho de columnas del resumen
        for col_idx, col in enumerate(
            ws.iter_cols(min_row=cabecera, max_row=cabecera), start=1
        ):
            max_len = max((len(str(c.value)) for c in col if c.value), default=10)
            ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 4, 30)

        # Totales generales al pie
        fila_total = cabecera + len(resumen) + 2
        ws.cell(row=fila_total, column=1,
                value="TOTAL PROVINCIA:").font = Font(bold=True)

        ws.cell(row=fila_total, column=2, value=sum(r["Total HBLs"] for r in resumen))
        ws.cell(row=fila_total, column=3, value=sum(r["Total Bultos"] for r in resumen))
        ws.cell(row=fila_total, column=4, value=sum(r["Total Paradas"] for r in resumen))
        ws.cell(row=fila_total, column=5,
                value=round(sum(r["Peso Total (Kg)"] for r in resumen), 2))
        ws.cell(row=fila_total, column=6,
                value=round(sum(r["Total a pagar (USD)"] for r in resumen), 2))
        ws.cell(row=fila_total, column=7,
                value=round(sum(r["A pagar entregadas (USD)"] for r in resumen), 2))

        for j in range(2, len(headers) + 1):
            c = ws.cell(row=fila_total, column=j)
            c.font = Font(bold=True, color=TINTA_TOTAL)
            c.fill = PatternFill("solid", fgColor=VERDE_TOTAL)
            c.alignment = Alignment(horizontal="left")

    output.seek(0)
    return output.getvalue()

# ============================================================
# EXPORTAR LA RUTA ORDENADA DE UN REPARTIDOR
# ============================================================
def _desglose_de_ruta(paradas: list[dict]) -> dict:
    """
    Paradas, bultos e importe de la cabecera provincial (la ciudad) y del
    resto, sobre las paradas que lleva la hoja.
    """
    ciudad = [p for p in paradas if p.get("tipo") == "cabecera"]
    municipios = [p for p in paradas if p.get("tipo") != "cabecera"]

    def bultos(grupo):
        total = sum(float(p.get("bultos") or 0) for p in grupo)
        return int(total) if total.is_integer() else round(total, 2)

    return {
        "paradas_ciudad": len(ciudad),
        "paradas_municipios": len(municipios),
        "bultos_ciudad": bultos(ciudad),
        "bultos_municipios": bultos(municipios),
        "importe_ciudad": round(sum(float(p.get("precio") or 0) for p in ciudad), 2),
        "importe_municipios": round(
            sum(float(p.get("precio") or 0) for p in municipios), 2
        ),
    }


def _agregar_totales_ruta(hoja, ruta: dict) -> int:
    """Pie con el resumen de la ruta y el aviso de cómo se calculó.

    Lleva el mismo desglose que los demás pies del Excel: paradas, bultos e
    importe de la cabecera provincial (la ciudad) y del resto de municipios. La hoja trae
    todas las paradas de la ruta, así que el total de las paradas y lo que se
    paga por ellas cuadran, y ``A PAGAR AL REPARTIDOR`` es la parte de las
    entregadas. Devuelve la fila de la nota final, para ajustarla al imprimir.
    """
    fila = hoja.max_row + 2
    desglose = _desglose_de_ruta(ruta.get("paradas") or [])
    resumen = [
        ("REPARTIDOR:", ruta["repartidor"], False, False),
        ("PROVINCIA:", ruta["provincia"], False, False),
        ("TOTAL PARADAS:", ruta["total_paradas"], False, False),
        ("PARADAS CIUDAD:", desglose["paradas_ciudad"], False, False),
        ("PARADAS MUNICIPIOS:", desglose["paradas_municipios"], False, False),
        ("BULTOS CIUDAD:", desglose["bultos_ciudad"], False, False),
        ("BULTOS MUNICIPIOS:", desglose["bultos_municipios"], False, False),
        ("TOTAL BULTOS:", ruta["total_bultos"], False, False),
        ("TOTAL PESO (KG):", ruta["total_peso"], False, False),
        ("DISTANCIA ESTIMADA (KM):", ruta["distancia_km"], False, False),
    ]
    origen = ruta.get("origen") or {}
    salida = {
        "base": origen.get("etiqueta") or "Base de salida",
        "cabecera": "Cabecera provincial",
        "primera_parada": "Primera parada (sin salida ubicada)",
    }.get(origen.get("tipo"))
    if salida:
        resumen.insert(1, ("SALIDA:", salida, False, False))

    if ruta.get("total_importe") is not None:
        resumen.append(
            ("TOTAL A PAGAR CIUDAD:", desglose["importe_ciudad"], True, False)
        )
        resumen.append(
            (
                "TOTAL A PAGAR MUNICIPIOS:",
                desglose["importe_municipios"],
                True,
                False,
            )
        )
        resumen.append(
            ("TOTAL DE LAS PARADAS (USD):", ruta["total_importe"], True, False)
        )
    if ruta.get("paradas_entregadas") is not None:
        resumen.append(
            ("PARADAS ENTREGADAS:", ruta["paradas_entregadas"], False, False)
        )
    if ruta.get("importe_entregadas") is not None:
        resumen.append(
            (
                "A PAGAR AL REPARTIDOR (ENTREGADAS, USD):",
                ruta["importe_entregadas"],
                True,
                True,
            )
        )

    if ruta.get("aproximadas"):
        resumen.append(
            ("PARADAS CON UBICACIÓN APROXIMADA:", ruta["aproximadas"], False, False)
        )
    if ruta.get("sin_ubicar"):
        resumen.append(("PARADAS SIN UBICAR:", ruta["sin_ubicar"], False, False))

    _escribir_pie(hoja, resumen, fila)

    nota = fila + len(resumen) + 1
    celda = hoja.cell(
        row=nota,
        column=1,
        value=(
            "Orden por cercanía desde el punto de salida del repartidor; si no "
            "tiene uno asignado, desde la cabecera provincial. La distancia "
            "está estimada por carretera y los kilómetros son acumulados."
        ),
    )
    celda.font = Font(italic=True, color="595959")
    return nota


# Anchos pensados para doblar la hoja de ruta en el campo: la dirección es la
# columna que más ocupa y el resto se ajusta para que quepa en un A4 horizontal.
ANCHOS_RUTA = {
    "Parada": 7,
    "Municipio": 18,
    "Dirección": 40,
    "Destinatario": 26,
    "Teléfono": 13,
    "HBLs": 22,
    "Bultos": 7,
    "Peso (Kg)": 9,
    "Estado": 11,
    "Tipo de parada": 18,
    "Importe (USD)": 12,
    "Km acumulados": 11,
    "Ubicación": 12,
}


def _preparar_ruta_para_imprimir(
    hoja, columnas: list, filas: int, nota: int, fila_cabecera: int = 1
) -> None:
    """Deja la hoja lista para imprimir y llevar encima.

    Congela la cabecera y la columna de la parada, activa el autofiltro sobre
    los datos (sin incluir el pie de totales), repite la cabecera en cada
    página y ajusta la impresión a una hoja de ancho en A4 horizontal.
    """
    hoja.freeze_panes = f"B{fila_cabecera + 1}"
    if filas > 0:
        hoja.auto_filter.ref = (
            f"A{fila_cabecera}:{get_column_letter(len(columnas))}"
            f"{fila_cabecera + filas}"
        )

    for indice, columna in enumerate(columnas, start=1):
        ancho = ANCHOS_RUTA.get(columna)
        if ancho:
            hoja.column_dimensions[get_column_letter(indice)].width = ancho
    for fila in hoja.iter_rows(
        min_row=fila_cabecera + 1, max_row=fila_cabecera + filas
    ):
        for celda in fila:
            celda.alignment = Alignment(vertical="top", wrap_text=True)

    # La nota del pie ocupa todo el ancho para que no se corte al imprimir.
    if nota:
        if len(columnas) > 1:
            hoja.merge_cells(
                start_row=nota, start_column=1, end_row=nota, end_column=len(columnas)
            )
        hoja.cell(row=nota, column=1).alignment = Alignment(
            vertical="top", wrap_text=True
        )
        hoja.row_dimensions[nota].height = 30

    # Al imprimir se repite la cabecera; si hay título, también el manifiesto.
    hoja.print_title_rows = f"1:{fila_cabecera}" if fila_cabecera > 1 else "1:1"
    hoja.print_options.horizontalCentered = True
    hoja.page_setup.orientation = "landscape"
    hoja.page_setup.paperSize = hoja.PAPERSIZE_A4
    hoja.page_setup.fitToWidth = 1
    hoja.page_setup.fitToHeight = 0
    hoja.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    hoja.page_margins.left = 0.3
    hoja.page_margins.right = 0.3
    hoja.page_margins.top = 0.4
    hoja.page_margins.bottom = 0.4


# Columnas de la hoja de ruta, en el mismo orden en que se imprimen.
COLUMNAS_RUTA = [
    "Parada", "HBLs", "Destinatario", "Dirección", "Municipio", "Teléfono",
    "Bultos", "Peso (Kg)", "Estado", "Tipo de parada",
    "Importe (USD)", "Km acumulados", "Ubicación",
]

# La hoja del repartidor no lleva el tipo ni el importe de cada parada: las
# tarifas no se enseñan al repartidor, solo los totales del pie.
COLUMNAS_RUTA_REPARTIDOR = [
    columna
    for columna in COLUMNAS_RUTA
    if columna not in ("Tipo de parada", "Importe (USD)")
]

ETIQUETAS_UBICACION = {
    "direccion": "Exacta",
    "municipio": "Aproximada",
    "manual": "Corregida",
    None: "Sin ubicar",
}


def _tabla_de_ruta(ruta: dict, con_tarifas: bool = True) -> pd.DataFrame:
    """
    Filas de la hoja de ruta, con las columnas de la pantalla.

    La hoja lleva todas las paradas que recibe la ruta, sea cual sea su estado:
    los HBL entregados siguen en el listado y en el pie, para que el reparto
    quede documentado completo. Con `con_tarifas=False` (el repartidor) no
    lleva el tipo ni el importe de cada parada: solo los totales del pie.
    """
    etiquetas_precision = ETIQUETAS_UBICACION
    filas = [
        {
            "Parada": parada["orden"],
            "Municipio": parada["municipio"],
            "Dirección": parada["direccion"],
            "Destinatario": parada["destinatario"],
            "Teléfono": parada["telefono"],
            "HBLs": ", ".join(parada["hbls"]),
            "Bultos": parada["bultos"],
            "Peso (Kg)": round(parada["peso"], 1),
            "Estado": parada["estado"],
            "Tipo de parada": ETIQUETAS_TIPO.get(parada.get("tipo"), ""),
            "Importe (USD)": parada.get("precio"),
            "Km acumulados": (
                parada["tramo_km"] if parada["tramo_km"] is not None else ""
            ),
            "Ubicación": etiquetas_precision.get(parada["precision"], "Sin ubicar"),
        }
        for parada in ruta["paradas"]
    ]

    columnas = COLUMNAS_RUTA if con_tarifas else COLUMNAS_RUTA_REPARTIDOR
    return pd.DataFrame(filas, columns=columnas)


def _nombre_de_hoja(texto: str) -> str:
    """Nombre válido de hoja: Excel no admite \\ / * ? : [ ] y corta en 31."""
    return re.sub(r"[\\/*?:\[\]]", "_", str(texto))[:31]


def _hoja_de_ruta(
    writer,
    ruta: dict,
    nombre_hoja: str,
    con_tarifas: bool = True,
    manifiesto: str | None = None,
) -> None:
    """Escribe la hoja de una ruta, lista para imprimir, con su nombre."""
    tabla = _tabla_de_ruta(ruta, con_tarifas)

    hoja, cabecera = _escribir_tabla(writer, tabla, nombre_hoja, manifiesto)
    if con_tarifas:
        _moneda_en_columna(hoja, fila_cabecera=cabecera)
    nota = _agregar_totales_ruta(hoja, ruta)
    columnas = COLUMNAS_RUTA if con_tarifas else COLUMNAS_RUTA_REPARTIDOR
    _preparar_ruta_para_imprimir(
        hoja, columnas, len(tabla), nota, fila_cabecera=cabecera
    )


def exportar_ruta_repartidor_excel(ruta: dict, manifiesto: str | None = None) -> bytes:
    """
    Excel de la ruta de un repartidor, en el mismo orden que la pantalla.

    Columnas: Parada | HBLs | Destinatario | Dirección | Municipio |
    Teléfono | Bultos | Peso (Kg) | Estado | Tipo de parada | Importe (USD) |
    Km acumulados | Ubicación
    """
    output = BytesIO()

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        _hoja_de_ruta(
            writer,
            ruta,
            _nombre_de_hoja(f"Ruta {ruta['repartidor']}"),
            con_tarifas=False,
            manifiesto=manifiesto,
        )

    output.seek(0)
    return output.getvalue()


def exportar_rutas_repartidor_excel(
    rutas: list[dict], manifiesto: str | None = None
) -> bytes:
    """
    Excel con todas las provincias asignadas a un repartidor.

    Una hoja por provincia, con el mismo formato que la ruta de una sola, y una
    hoja "Resumen" delante con los totales de cada provincia y los de todas.
    """
    output = BytesIO()
    resumen = []

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        for ruta in rutas:
            _hoja_de_ruta(
                writer,
                ruta,
                _nombre_de_hoja(f"Ruta {ruta['provincia']}"),
                con_tarifas=False,
                manifiesto=manifiesto,
            )
            resumen.append(
                {
                    "Provincia": ruta["provincia"],
                    "Municipios": len(ruta.get("municipios") or []),
                    "Paradas": ruta["total_paradas"],
                    "HBLs": sum(len(p["hbls"]) for p in ruta["paradas"]),
                    "Bultos": ruta["total_bultos"],
                    "Peso (Kg)": ruta["total_peso"],
                    "Total a pagar (USD)": ruta["total_importe"],
                    "A pagar entregadas (USD)": ruta["importe_entregadas"],
                }
            )

        nombre_resumen = "Resumen"
        tabla = pd.DataFrame(resumen)
        hoja, cabecera = _escribir_tabla(
            writer, tabla, nombre_resumen, manifiesto
        )
        _moneda_en_columna(hoja, "Total a pagar (USD)", cabecera)
        _moneda_en_columna(hoja, "A pagar entregadas (USD)", cabecera)

        # Fila de totales, con el mismo verde de cierre de los demás pies.
        fila = hoja.max_row + 2
        hoja.cell(row=fila, column=1, value="TOTAL REPARTIDOR:").font = Font(
            bold=True, color=TINTA_TOTAL
        )
        totales = [
            (3, tabla["Paradas"].sum()),
            (4, tabla["HBLs"].sum()),
            (5, tabla["Bultos"].sum()),
            (6, round(float(tabla["Peso (Kg)"].sum()), 1)),
            (7, round(float(tabla["Total a pagar (USD)"].sum()), 2)),
            (8, round(float(tabla["A pagar entregadas (USD)"].sum()), 2)),
        ]
        for columna, valor in totales:
            celda = hoja.cell(row=fila, column=columna, value=valor)
            celda.font = Font(bold=True, color=TINTA_TOTAL)
            celda.fill = PatternFill("solid", fgColor=VERDE_TOTAL)
            celda.alignment = Alignment(horizontal="left")

        # El resumen va primero, para que se vea antes que las provincias.
        writer.book.move_sheet(
            nombre_resumen,
            offset=-writer.book.sheetnames.index(nombre_resumen),
        )

    output.seek(0)
    return output.getvalue()
