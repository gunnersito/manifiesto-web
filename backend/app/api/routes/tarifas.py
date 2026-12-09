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
from app.core.database import guardar_municipios_cabecera, guardar_precios_parada
from app.services.tarifas_service import obtener_tarifas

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


@router.get("")
def consultar_tarifas():
    """Precios por parada y cabecera de cada provincia."""
    return obtener_tarifas()


@router.put("", dependencies=[Depends(verificar_admin)])
def cambiar_tarifas(datos: TarifasUpdate):
    """
    Cambia los precios y, si se envían, las cabeceras provinciales.

    Las cabeceras se validan antes de guardar los precios: si alguna viene sin
    provincia o repetida, la petición falla sin dejar los precios cambiados a
    medias.

    Un municipio en blanco deja la provincia sin cabecera y todas sus paradas
    se cobran al precio de cabecera, que es el caso de La Habana.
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
            cabeceras[provincia] = municipio

    guardar_precios_parada(datos.precio_cabecera, datos.precio_municipio)
    if cabeceras is not None:
        guardar_municipios_cabecera(cabeceras)

    return obtener_tarifas()
