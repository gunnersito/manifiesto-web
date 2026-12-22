import { api } from "./client";
import { descargarExcel } from "./descargas";

// ============================================================
// RUTAS DE REPARTO
// ============================================================
// Lo que se paga por las paradas: `importe` cuenta todas y las otras dos solo
// las que están en estado Entregada, que es lo que se le paga al repartidor.
export interface ImportesParada {
  importe: number;
  paradas_entregadas: number;
  importe_entregadas: number;
}

export interface MunicipioRuta extends ImportesParada {
  municipio: string;
  paradas: number;
  bultos: number;
  ubicadas: number;
  repartidor: string | null;
}

export interface RepartidorRuta extends ImportesParada {
  nombre: string;
  municipios: string[];
  paradas: number;
  bultos: number;
}

export interface ResumenRutas {
  provincia: string;
  municipios: MunicipioRuta[];
  repartidores: RepartidorRuta[];
  total_paradas: number;
  total_bultos: number;
  total_importe: number;
  paradas_entregadas: number;
  importe_entregadas: number;
  pendientes_geocodificar: number;
  fallidas: number;
  corregidas: number;
}

export interface ParadaRuta {
  clave: string;
  orden: number;
  municipio: string;
  direccion: string;
  // Dirección tal y como viene en el manifiesto, aunque se haya corregido.
  direccion_original: string;
  remitente: string;
  destinatario: string;
  telefono: string;
  hbls: string[];
  // Estado de cada HBL por separado. Puede faltar en respuestas antiguas.
  estados_hbl?: Record<string, string>;
  bultos: number;
  peso: number;
  estado: string;
  // El admin recibe el tipo y el precio de cada parada. El repartidor no ve
  // tarifas: esas paradas llegan sin estos dos campos.
  tipo?: "cabecera" | "municipio";
  precio?: number;
  lat: number | null;
  lon: number | null;
  precision: "direccion" | "municipio" | "manual" | null;
  tramo_km: number | null;
}

export interface PuntoPartida {
  id: number;
  nombre: string;
  direccion: string;
  lat: number;
  lon: number;
}

// Un lugar que devuelve el mapa al buscar la base de salida. `aproximado`
// indica que el punto es el centro de un municipio, no la dirección exacta;
// `misma_provincia` avisa si el lugar cae fuera de la provincia del manifiesto
// (null cuando el mapa no dice la provincia del resultado).
export interface ResultadoLugar {
  lat: number;
  lon: number;
  etiqueta: string;
  aproximado: boolean;
  provincia: string | null;
  misma_provincia: boolean | null;
}

export interface BusquedaPuntosPartida {
  resultados: ResultadoLugar[];
  respaldo: boolean;
  mensaje: string | null;
}

// De dónde arranca la ruta: una base del catálogo, la cabecera provincial o,
// si no hay coordenadas, la primera parada.
export type TipoOrigenRuta = "base" | "cabecera" | "primera_parada";

export interface OrigenRuta {
  lat: number | null;
  lon: number | null;
  etiqueta: string | null;
  tipo: TipoOrigenRuta;
  punto_id: number | null;
  direccion: string;
}

export interface RutaRepartidor {
  repartidor: string;
  provincia: string;
  municipios?: string[];
  origen?: OrigenRuta | null;
  paradas: ParadaRuta[];
  distancia_km: number;
  total_paradas: number;
  total_bultos: number;
  total_peso: number;
  total_importe: number;
  paradas_entregadas: number;
  importe_entregadas: number;
  sin_ubicar: number;
  aproximadas: number;
  mensaje?: string | null;
}

export interface ProgresoGeocodificacion {
  provincia: string;
  procesadas: number;
  ubicadas: number;
  aproximadas: number;
  fallidas: number;
  pendientes_antes: number;
  pendientes: number;
}

export async function obtenerResumenRutas(
  manifiestoId: number,
  provincia: string
): Promise<ResumenRutas> {
  const params = new URLSearchParams({ provincia });
  const response = await api.get(`/rutas/${manifiestoId}?${params.toString()}`);
  return response.data;
}

export async function obtenerRutaRepartidor(
  manifiestoId: number,
  nombre: string,
  provincia: string,
  soloPendientes: boolean = true
): Promise<RutaRepartidor> {
  const params = new URLSearchParams({
    provincia,
    solo_pendientes: String(soloPendientes),
  });
  const response = await api.get(
    `/rutas/${manifiestoId}/repartidor/${encodeURIComponent(nombre)}?${params.toString()}`
  );
  return response.data;
}

export async function prepararCoordenadas(
  manifiestoId: number,
  provincia: string,
  limite: number = 20
): Promise<ProgresoGeocodificacion> {
  const params = new URLSearchParams({ provincia, limite: String(limite) });
  const response = await api.post(
    `/rutas/${manifiestoId}/geocodificar?${params.toString()}`,
    {},
    { timeout: 180000 }
  );
  return response.data;
}

export async function obtenerRepartidores(): Promise<string[]> {
  const response = await api.get("/rutas/repartidores");
  return response.data.repartidores;
}

export async function crearRepartidor(nombre: string): Promise<string[]> {
  const response = await api.post("/rutas/repartidores", { nombre });
  return response.data.repartidores;
}

export async function editarRepartidor(
  nombre: string,
  nuevo: string
): Promise<string[]> {
  const response = await api.put(
    `/rutas/repartidores/${encodeURIComponent(nombre)}`,
    { nombre: nuevo }
  );
  return response.data.repartidores;
}

export async function eliminarRepartidor(nombre: string): Promise<string[]> {
  const response = await api.delete(
    `/rutas/repartidores/${encodeURIComponent(nombre)}`
  );
  return response.data.repartidores;
}

export async function asignarRepartidor(
  manifiestoId: number,
  provincia: string,
  municipio: string,
  repartidor: string | null
): Promise<void> {
  await api.put("/rutas/asignaciones", {
    manifiesto_id: manifiestoId,
    provincia,
    municipio,
    repartidor,
  });
}

// Asigna todos los municipios de la provincia a un mismo repartidor.
export async function asignarRepartidorATodos(
  manifiestoId: number,
  provincia: string,
  repartidor: string
): Promise<{ repartidor: string; municipios: string[] }> {
  const response = await api.put("/rutas/asignaciones/todos", {
    manifiesto_id: manifiestoId,
    provincia,
    repartidor,
  });
  return response.data;
}

export async function asignarSalidaRuta(
  manifiestoId: number,
  provincia: string,
  repartidor: string,
  puntoId: number | null
): Promise<void> {
  await api.put(`/rutas/${manifiestoId}/salida`, {
    provincia,
    repartidor,
    punto_id: puntoId,
  });
}

// Descarga la ruta de un repartidor en Excel, en el mismo orden que la pantalla.
// El archivo lleva todas las paradas, también las cerradas, para que el pie cuadre.
export async function descargarRutaRepartidorExcel(
  manifiestoId: number,
  nombre: string,
  provincia: string
): Promise<void> {
  const params = new URLSearchParams({ provincia });
  const response = await api.get(
    `/rutas/${manifiestoId}/repartidor/${encodeURIComponent(nombre)}/excel?${params.toString()}`,
    { responseType: "blob", timeout: 120000 }
  );

  descargarExcel(
    response.data,
    `ruta_${nombre}_${provincia}.xlsx`.replace(/[^\w.\-]+/g, "_")
  );
}


// ============================================================
// MI RUTA (LO QUE VE LA CUENTA DE REPARTO)
// ============================================================
// Todo sale del repartidor de la sesión: la cuenta no manda su nombre, así que
// no puede pedir la ruta de otra.
export interface ProvinciaMiRuta {
  provincia: string;
  municipios: string[];
  paradas: number;
  hbls: number;
  bultos: number;
  peso: number;
  importe: number;
  paradas_entregadas: number;
  importe_entregadas: number;
  pendientes: number;
  distancia_km: number;
}

export interface MiRuta {
  repartidor: string;
  manifiesto_id: number;
  provincias: ProvinciaMiRuta[];
  totales: {
    provincias: number;
    paradas: number;
    hbls: number;
    bultos: number;
    peso: number;
    importe: number;
    pendientes: number;
    paradas_entregadas: number;
    importe_entregadas: number;
  };
}

export async function obtenerMiRuta(manifiestoId: number): Promise<MiRuta> {
  const params = new URLSearchParams({ manifiesto_id: String(manifiestoId) });
  const response = await api.get(`/rutas/mios?${params.toString()}`);
  return response.data;
}

export async function obtenerMiRutaProvincia(
  manifiestoId: number,
  provincia: string
): Promise<RutaRepartidor> {
  const params = new URLSearchParams({ manifiesto_id: String(manifiestoId) });
  const response = await api.get(
    `/rutas/mios/${encodeURIComponent(provincia)}?${params.toString()}`
  );
  return response.data;
}

export type EstadoRepartidor = "Entregada" | "Devuelto Almacén";

// El repartidor marca un HBL de su ruta como Entregada o Devuelto Almacén.
// La API comprueba que el HBL es de uno de sus municipios asignados.
export async function actualizarEstadoRepartidor(
  manifiestoId: number,
  hbl: string,
  estado: EstadoRepartidor
): Promise<{ hbl: string; estado: string; cambiado: boolean }> {
  const response = await api.post("/rutas/mios/estado", {
    manifiesto_id: manifiestoId,
    hbl,
    estado,
  });
  return response.data;
}

// Descarga de una vez todas las provincias asignadas: una hoja por provincia
// con todos sus HBL y un resumen delante con lo que se paga por cada una.
export async function descargarMiRutaCompletaExcel(
  manifiestoId: number
): Promise<void> {
  const params = new URLSearchParams({ manifiesto_id: String(manifiestoId) });
  const response = await api.get(`/rutas/mios/excel?${params.toString()}`, {
    responseType: "blob",
    timeout: 120000,
  });

  descargarExcel(response.data, "ruta_todas_mis_provincias.xlsx");
}

// El manifiesto completo, pero solo con los municipios asignados: las mismas
// hojas y totales que el "Excel completo" del admin.
export async function descargarMiManifiestoExcel(
  manifiestoId: number
): Promise<void> {
  const response = await api.get(
    `/manifiestos/exportar-mis-municipios/${manifiestoId}`,
    { responseType: "blob", timeout: 180000 }
  );

  descargarExcel(response.data, "manifiesto_mis_municipios.xlsx");
}

// Descarga la provincia con todas sus paradas, HBL y bultos, en el orden de la
// pantalla y con el pie de totales del Excel de rutas.
export async function descargarMiRutaExcel(
  manifiestoId: number,
  provincia: string
): Promise<void> {
  const params = new URLSearchParams({ manifiesto_id: String(manifiestoId) });
  const response = await api.get(
    `/rutas/mios/${encodeURIComponent(provincia)}/excel?${params.toString()}`,
    { responseType: "blob", timeout: 120000 }
  );

  descargarExcel(
    response.data,
    `ruta_${provincia}.xlsx`.replace(/[^\w.\-]+/g, "_")
  );
}


// ============================================================
// CORRECCIONES A MANO DE LA UBICACIÓN
// ============================================================
export async function corregirUbicacionParada(datos: {
  provincia: string;
  municipio: string;
  direccion: string;
  direccion_corregida?: string;
  lat: number;
  lon: number;
}): Promise<void> {
  await api.put("/rutas/paradas/correccion", datos);
}

export async function quitarCorreccionParada(
  provincia: string,
  municipio: string,
  direccion: string
): Promise<void> {
  const params = new URLSearchParams({ provincia, municipio, direccion });
  await api.delete(`/rutas/paradas/correccion?${params.toString()}`);
}

export async function buscarUbicacionParada(
  direccion: string,
  municipio: string,
  provincia: string
): Promise<{ lat: number | null; lon: number | null }> {
  const response = await api.post(
    "/rutas/paradas/buscar",
    { direccion, municipio, provincia },
    { timeout: 60000 }
  );
  return response.data;
}


// ============================================================
// PUNTOS DE PARTIDA (BASES DE SALIDA)
// ============================================================
export async function obtenerPuntosPartida(): Promise<PuntoPartida[]> {
  const response = await api.get("/rutas/puntos-partida");
  return response.data.puntos;
}

export async function crearPuntoPartida(datos: {
  nombre: string;
  direccion: string;
  lat: number;
  lon: number;
}): Promise<{ puntos: PuntoPartida[]; id: number }> {
  const response = await api.post("/rutas/puntos-partida", datos);
  return response.data;
}

// Cambia nombre, dirección y coordenadas de una base sin crear otra.
export async function actualizarPuntoPartida(
  id: number,
  datos: {
    nombre: string;
    direccion: string;
    lat: number;
    lon: number;
  }
): Promise<{ puntos: PuntoPartida[]; id: number }> {
  const response = await api.put(`/rutas/puntos-partida/${id}`, datos);
  return response.data;
}

export async function eliminarPuntoPartida(id: number): Promise<PuntoPartida[]> {
  const response = await api.delete(`/rutas/puntos-partida/${id}`);
  return response.data.puntos;
}

// Fija las coordenadas de la cabecera provincial, que es el punto de salida
// de los repartidores que no tienen una base asignada.
export async function actualizarCabeceraProvincial(
  provincia: string,
  lat: number,
  lon: number
): Promise<{ provincia: string; lat: number; lon: number }> {
  const response = await api.put(
    `/rutas/cabeceras/${encodeURIComponent(provincia)}`,
    { lat, lon }
  );
  return response.data;
}

export async function buscarPuntoPartida(
  direccion: string,
  municipio: string,
  provincia: string
): Promise<BusquedaPuntosPartida> {
  const response = await api.post(
    "/rutas/puntos-partida/buscar",
    { direccion, municipio, provincia },
    { timeout: 60000 }
  );
  return response.data;
}
