"""
Tarifas por parada.

Se cobran dos precios: uno para las paradas en la cabecera provincial y otro
para las del resto de municipios. Qué municipio es la cabecera de cada
provincia también se configura aquí; se aplica al calcular las paradas de un
manifiesto.
"""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.routes.manifiestos import verificar_admin, verificar_lector
from app.core.config import PROVINCIAS_SIN_CABECERA
from app.core.database import guardar_municipios_cabecera, guardar_precios_parada
from app.services.paradas_service import normalizar_texto
from app.services.tarifas_service import obtener_tarifas

# Provincias que no tienen cabecera provincial (La Habana), sin acentos ni
# mayúsculas para comparar con lo que llegue de la petición.
_PROVINCIAS_SIN_CABECERA = {normalizar_texto(p) for p in PROVINCIAS_SIN_CABECERA}

router = APIRouter(
    prefix="/tarifas",
    tags=["Tarifas"],
    dependencies=[Depends(verificar_lector)],
)


class CabeceraBase(BaseModel):
    provincia: str
    municipio: str


class TarifasUpdate(BaseModel):
    precio_cabecera: float = Field(ge=0)
    precio_municipio: float = Field(ge=0)
    cabeceras: Optional[List[CabeceraBase]] = None


@router.get("", dependencies=[Depends(verificar_admin)])
def consultar_tarifas():
    """Precios por parada y cabecera de cada provincia. Solo del admin.

    Se configuran en la pantalla de Configuración; las exportaciones calculan
    los importes en el servidor, así que el resto de roles no los necesitan.
    """
    return obtener_tarifas()


@router.put("", dependencies=[Depends(verificar_admin)])
def cambiar_tarifas(datos: TarifasUpdate):
    """
    Cambia los precios y, si se envían, las cabeceras provinciales.

    Las cabeceras se validan antes de guardar los precios: si alguna viene sin
    provincia o repetida, la petición falla sin dejar los precios cambiados a
    medias.

    Un municipio en blanco deja la provincia sin cabecera y todas sus paradas
    se cobran al precio de cabecera, que es el caso de La Habana. A una
    provincia sin cabecera no se le puede guardar ningún municipio: la
    petición falla en vez de guardar un valor que el arranque borraría.
    """
    cabeceras = None
    if datos.cabeceras is not None:
        cabeceras = {}
        for cabecera in datos.cabeceras:
            provincia = cabecera.provincia.strip()
            municipio = cabecera.municipio.strip()
            if not provincia:
                raise HTTPException(
                    status_code=400,
                    detail="Cada cabecera necesita la provincia",
                )
            if provincia in cabeceras:
                raise HTTPException(
                    status_code=400,
                    detail=f"La provincia {provincia} viene repetida en las cabeceras",
                )
            if municipio and normalizar_texto(provincia) in _PROVINCIAS_SIN_CABECERA:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"{provincia} no tiene cabecera provincial: deja el campo "
                        "en blanco."
                    ),
                )
            cabeceras[provincia] = municipio

    guardar_precios_parada(datos.precio_cabecera, datos.precio_municipio)
    if cabeceras is not None:
        guardar_municipios_cabecera(cabeceras)

    return obtener_tarifas()
