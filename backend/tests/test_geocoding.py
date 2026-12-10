"""
Pruebas del cliente del servicio de mapas.

Se usa un cliente falso: no se sale a la red y las esperas entre reintentos se
anulan para que la prueba sea rápida.
"""
import httpx
import pytest

from app.services import geocoding_service
from app.services.geocoding_service import GeocodificacionError, consultar

URL = "https://nominatim.openstreetmap.org/search"


def _respuesta(codigo: int, datos=None, cabeceras=None) -> httpx.Response:
    return httpx.Response(
        codigo,
        json=datos if datos is not None else [],
        headers=cabeceras or {},
        request=httpx.Request("GET", URL),
    )


class ClienteFalso:
    """Devuelve las respuestas en orden y apunta cuántas peticiones recibió."""

    def __init__(self, respuestas):
        self.respuestas = list(respuestas)
        self.llamadas = 0

    def get(self, url, params=None):
        self.llamadas += 1
        return self.respuestas.pop(0)


@pytest.fixture(autouse=True)
def sin_esperas(monkeypatch):
    """Sin pausas reales: la prueba no debe tardar segundos."""
    monkeypatch.setattr(geocoding_service.time, "sleep", lambda segundos: None)


def test_reintenta_cuando_el_mapa_esta_saturado():
    cliente = ClienteFalso([_respuesta(429), _respuesta(200, [{"lat": "23.1", "lon": "-82.4"}])])

    assert consultar(cliente, "Calle 1, Centro Habana") == (23.1, -82.4)
    assert cliente.llamadas == 2


def test_respeta_retry_after_cuando_viene(monkeypatch):
    esperas = []
    monkeypatch.setattr(
        geocoding_service.time, "sleep", lambda segundos: esperas.append(segundos)
    )
    cliente = ClienteFalso(
        [
            _respuesta(429, cabeceras={"Retry-After": "0.5"}),
            _respuesta(200, [{"lat": "1", "lon": "2"}]),
        ]
    )

    consultar(cliente, "Calle 1")

    assert esperas == [0.5]


def test_tras_varios_429_avisa_de_que_esta_saturado():
    cliente = ClienteFalso([_respuesta(429), _respuesta(429), _respuesta(429)])

    with pytest.raises(GeocodificacionError) as error:
        consultar(cliente, "Calle 1")

    assert cliente.llamadas == geocoding_service.REINTENTOS
    assert "saturado" in str(error.value)
    assert "429" in str(error.value)


def test_un_codigo_distinto_no_se_reintenta():
    cliente = ClienteFalso([_respuesta(400)])

    with pytest.raises(GeocodificacionError) as error:
        consultar(cliente, "Calle 1")

    assert cliente.llamadas == 1
    assert "400" in str(error.value)
