"""
Configuración global del backend.
"""
import json
import os
from pathlib import Path

from dotenv import load_dotenv

# --- Rutas ---
BASE_DIR = Path(__file__).resolve().parent.parent.parent  # backend/

# Se carga antes de leer cualquier variable, para que backend/.env sirva también
# para SECRET_KEY y CORS_ORIGINS. Las variables reales del entorno mandan: en
# Render o Vercel, load_dotenv no las sobrescribe.
load_dotenv(BASE_DIR / ".env")

# --- Fuzzy matching ---
UMBRAL_SIMILITUD = 0.90

# --- Columnas del manifiesto ---
COL_HBL = "HBL Número"
COL_BULTOS = "Bultos (Cant.)"
COL_DIRECCION = "Direccion del destinatario"
COL_PROVINCIA = "Provincia"
COL_MUNICIPIO = "Municipio"
COL_PARADAS = "Paradas"

# --- Estados de entrega ---
ESTADOS = ["Pendiente", "Despachada", "Devuelto Almacén", "Entregada"]
ESTADO_DEFAULT = "Pendiente"

# --- CORS (para el frontend) ---
# Lista de orígenes permitidos. Se puede sobrescribir sin tocar código con la
# variable de entorno CORS_ORIGINS (varios orígenes separados por comas).
CORS_ORIGINS_DEFAULT = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://manifiesto-80y4b5dr3-manifiesto1.vercel.app",
]

_cors_entorno = os.getenv("CORS_ORIGINS", "")
_cors_desde_entorno = [origen.strip().rstrip("/") for origen in _cors_entorno.split(",") if origen.strip()]
if "*" in _cors_desde_entorno:
    raise RuntimeError(
        "CORS_ORIGINS no admite '*'. Escribe los orígenes completos separados por "
        "comas (por ejemplo https://tu-app.vercel.app): un comodín deja la API "
        "abierta a cualquier web."
    )
if _cors_entorno and not _cors_desde_entorno:
    raise RuntimeError(
        "CORS_ORIGINS está definida pero no contiene ningún origen válido. "
        "Separa los orígenes con comas (por ejemplo https://tu-app.vercel.app) "
        "o borra la variable para usar los orígenes por defecto."
    )

CORS_ORIGINS = _cors_desde_entorno or CORS_ORIGINS_DEFAULT

# --- Columnas del manifiesto sin campo propio en la tabla `hbls` ---
# Las exportaciones escriben todo el detalle del Excel, así que estas columnas
# se guardan tal cual (tipos incluidos) en `hbls.datos_extra`.
COLUMNAS_EXTRA = [
    "M3",
    "DNI/PASAPORTE:",
    "No. de Carnet de Identidad:",
    "Correo electrónico",
    "Categoría/Operación",
]

# --- Orden de columnas de salida ---
ORDEN_COLUMNAS_SALIDA = [
    "HBL Número",
    "Bultos (Cant.)",
    "Peso (Kg)",
    "M3",
    "Nombre y Apellidos del REMITENTE:",
    "Nombre y Apellidos del DESTINATARIO:",
    "Direccion del destinatario",
    "Provincia",
    "Municipio",
    "Teléfono del DESTINATARIO",
    "DNI/PASAPORTE:",
    "No. de Carnet de Identidad:",
    "Correo electrónico",
    "Contenido del paquete (Descripción)",
    "Categoría/Operación",
    "Paradas",
    "Estado",
]

# --- Orden de provincias (oeste → este) ---
# Fuente única compartida con el frontend: orden-provincias.json en la raíz del
# repo. Se puede apuntar a otro sitio con ORDEN_PROVINCIAS_PATH.
ORDEN_PROVINCIAS_PATH = Path(
    os.getenv("ORDEN_PROVINCIAS_PATH") or BASE_DIR.parent / "orden-provincias.json"
)
ORDEN_PROVINCIAS = json.loads(ORDEN_PROVINCIAS_PATH.read_text(encoding="utf-8"))

# --- Tarifas por parada ---
# Lo que se paga por cada parada: una en la cabecera provincial y otra en el
# resto de municipios. Se cambian en Configuración; estos son los valores con
# los que arranca una instalación nueva.
PRECIO_PARADA_CABECERA = 5.0
PRECIO_PARADA_MUNICIPIO = 10.0

# Municipio que es la cabecera de cada provincia. Se usa para sembrar la tabla
# y, al arrancar, para corregir las provincias sin cabecera; después manda lo
# que se guarde en Configuración. Un valor vacío deja la provincia sin
# cabecera: todas sus paradas se cobran al precio de cabecera. La Habana no
# tiene cabecera provincial.
MUNICIPIOS_CABECERA = {
    "Pinar del Río": "Pinar del Río",
    "Artemisa": "Artemisa",
    "La Habana": "",
    "Mayabeque": "San José de las Lajas",
    "Matanzas": "Matanzas",
    "Cienfuegos": "Cienfuegos",
    "Villa Clara": "Santa Clara",
    "Sancti Spíritus": "Sancti Spíritus",
    "Ciego de Ávila": "Ciego de Ávila",
    "Camagüey": "Camagüey",
    "Las Tunas": "Las Tunas",
    "Holguín": "Holguín",
    "Granma": "Bayamo",
    "Santiago de Cuba": "Santiago de Cuba",
    "Guantánamo": "Guantánamo",
    "Isla de la Juventud": "Nueva Gerona",
}

# Provincias que no tienen cabecera provincial. En cada arranque se vacía la
# cabecera que tuvieran guardada (las bases viejas guardaron "La Habana" y
# cobraban sus paradas a 10 USD). Las cabeceras válidas no se tocan.
PROVINCIAS_SIN_CABECERA = [
    provincia
    for provincia, municipio in MUNICIPIOS_CABECERA.items()
    if not municipio.strip()
]

# ============================================================
# SEGURIDAD Y AUTENTICACIÓN (JWT)
# ============================================================
# La clave secreta NUNCA se escribe en el código: se lee de la variable de
# entorno SECRET_KEY (Render/Vercel o backend/.env). Sin ella la API no arranca.
SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY or not SECRET_KEY.strip():
    raise RuntimeError(
        "Falta la variable de entorno SECRET_KEY. Defínela con un valor largo y "
        "aleatorio antes de arrancar la API (por ejemplo en Render o en backend/.env); "
        "no puede quedar en blanco."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 días de sesión

# ============================================================
# SUPABASE STORAGE
# ============================================================
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")