import { api } from "./client";
import { descargarExcel } from "./descargas";

// --- Tipos de datos que devuelve el backend ---
// --- Funciones de la API ---
export async function subirManifiesto(
    file: File,
    hoja?: string,
    umbral: number = 0.9
): Promise<GuardarManifiestoResponse> { 
  const formData = new FormData();
  formData.append("file", file);
  if (hoja) formData.append("hoja", hoja);
  formData.append("umbral", umbral.toString());
  const response = await api.post("/manifiestos/guardar", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export interface ParadaInfo {
  Parada: number;
  Destinatario: string;
  "Dirección": string;
  Municipio: string;
  "Cant HBLs": number;
  Bultos: number;
  "Peso (Kg)": number;
  Estado?: string;
  "Tipo de parada"?: "Cabecera provincial" | "Municipio";
  "Importe (USD)"?: number;
}

export interface ParadasResponse {
  provincia: string;
  total_paradas: number;
  total_hbls: number;
  total_hbls_sin_filtro?: number;
  total_importe?: number;
  paradas_entregadas?: number;
  importe_entregadas?: number;
  paradas: ParadaInfo[];
}

// ============================================================
// MANIFIESTOS PERSISTIDOS
// ============================================================
export interface ManifiestoResumen {
  provincia: string;
  hbls: number;
  paradas: number;
  bultos: number;
  municipios?: string[];
}

export interface ManifiestoMetadata {
  id: number;
  nombre_archivo: string;
  fecha_subida: string;
  total_filas: number;
  total_provincias: number;
  total_paradas: number;
  total_bultos: number;
  resumen: ManifiestoResumen[];
}

export interface ManifiestoEnLista {
  id: number;
  nombre_archivo: string;
  fecha_subida: string;
  total_filas: number;
  total_provincias: number;
  total_paradas: number;
  total_bultos: number;
}

export interface HBLRegistro {
  id: number;
  hbl: string;
  provincia: string;
  municipio: string;
  direccion: string;
  remitente: string;
  destinatario: string;
  telefono: string;
  contenido: string;
  bultos: number;
  peso: number;
  parada: number;
  estado: string;
}

export interface HBLsPaginaResponse {
  total: number;
  pagina: number;
  por_pagina: number;
  total_paginas: number;
  hbls: HBLRegistro[];
}

export interface GuardarManifiestoResponse {
  status: "success" | "already_exists";
  manifiesto_id: number;
  total_filas: number;
  provincias: ManifiestoResumen[];
  mensaje?: string;
  /** Municipios que heredaron el repartidor del manifiesto anterior. */
  asignaciones_copiadas?: number;
  /** Municipios del manifiesto que se quedaron sin repartidor. */
  municipios_sin_asignar?: MunicipioSinAsignar[];
}

export type MunicipioSinAsignar = { provincia: string; municipio: string };

// Reaplica la copia de asignaciones del manifiesto anterior a uno ya cargado.
export async function copiarAsignacionesAnteriores(
  manifiestoId: number
): Promise<{
  asignaciones_copiadas: number;
  municipios_sin_asignar: MunicipioSinAsignar[];
}> {
  const response = await api.post(
    `/manifiestos/${manifiestoId}/copiar-asignaciones`
  );
  return response.data;
}

export async function guardarManifiesto(
  file: File,
  umbral: number = 0.9
): Promise<GuardarManifiestoResponse> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("umbral", umbral.toString());

  const response = await api.post<GuardarManifiestoResponse>("/manifiestos/guardar", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function listarManifiestos(): Promise<ManifiestoEnLista[]> {
  const response = await api.get("/manifiestos/lista");
  return response.data.manifiestos;
}

export async function obtenerManifiesto(
  id: number
): Promise<ManifiestoMetadata> {
  const response = await api.get(`/manifiestos/${id}`);
  return response.data;
}

// La API rechaza más de 200 HBLs por página. Para traer un grupo entero hay
// que recorrer las páginas, como hace obtenerTodosLosHBLsFiltrados.
const MAX_POR_PAGINA = 200;

function limitarPorPagina(porPagina: number): number {
  return Math.min(Math.max(1, Math.trunc(porPagina) || 1), MAX_POR_PAGINA);
}

export async function obtenerHBLsManifiesto(
  id: number,
  pagina: number = 1,
  por_pagina: number = 15,
  busqueda: string = "",
  estado: string = "",
  provincia: string = "",
  municipio: string = "",
  direccion: string = ""
): Promise<HBLsPaginaResponse> {
  const params = new URLSearchParams({
    pagina: pagina.toString(),
    por_pagina: limitarPorPagina(por_pagina).toString(),
    busqueda,
    estado,
    provincia,
    municipio,
    direccion,
  });
  const response = await api.get(`/manifiestos/${id}/hbls?${params.toString()}`);
  return response.data;
}

// El listado tiene un tope de 200 por página, así que se pide por páginas
// hasta tener todos los HBLs que coinciden con el filtro.
export async function obtenerTodosLosHBLsFiltrados(
  id: number,
  filtros: {
    busqueda?: string;
    estado?: string;
    provincia?: string;
    municipio?: string;
    direccion?: string;
  } = {}
): Promise<HBLRegistro[]> {
  const todos: HBLRegistro[] = [];
  for (let pagina = 1; ; pagina++) {
    const datos = await obtenerHBLsManifiesto(
      id,
      pagina,
      200,
      filtros.busqueda || "",
      filtros.estado || "",
      filtros.provincia || "",
      filtros.municipio || "",
      filtros.direccion || ""
    );
    todos.push(...datos.hbls);
    if (pagina >= datos.total_paginas || datos.hbls.length === 0) break;
  }
  return todos;
}

export async function obtenerTodosLosHBLs(
  manifiestoId: number | null = null,
  pagina: number = 1,
  por_pagina: number = 15,
  busqueda: string = "",
  estado: string = "",
  provincia: string = ""
): Promise<HBLsPaginaResponse> {
  const params = new URLSearchParams({
    pagina: pagina.toString(),
    por_pagina: limitarPorPagina(por_pagina).toString(),
    manifiesto_id: (manifiestoId || 0).toString(), // 👈 Siempre enviamos un número
  });

  if (busqueda) params.append("busqueda", busqueda);
  if (estado) params.append("estado", estado);
  if (provincia) params.append("provincia", provincia);

  const response = await api.get(`/manifiestos/hbls?${params.toString()}`);
  return response.data;
}

export async function eliminarManifiesto(id: number): Promise<void> {
  await api.delete(`/manifiestos/${id}`);
}


// ============================================================
// EXPORTACIONES POR ID
// ============================================================
async function descargarArchivoPorId(
  url: string,
  nombreBase: string,
  prefijo: string
): Promise<void> {
  const response = await api.post(url, {}, {
    responseType: "blob",
    timeout: 120000
  });

  const nombreLimpio = nombreBase.replace(/\.xlsx?$/i, "");

  descargarExcel(response.data, `${prefijo}_${nombreLimpio}.xlsx`);
}

export async function exportarProvinciaPorId(
  manifiestoId: number,
  provincia: string,
  nombreBase: string = ""
): Promise<void> {
  const url = `/manifiestos/exportar-por-id/${manifiestoId}/${encodeURIComponent(provincia)}`;
  await descargarArchivoPorId(url, nombreBase || provincia, "manifiesto");
}

export async function exportarHojaRutaPorId(
  manifiestoId: number,
  provincia: string,
  nombreBase: string = ""
): Promise<void> {
  const url = `/manifiestos/exportar-ruta-por-id/${manifiestoId}/${encodeURIComponent(provincia)}`;
  await descargarArchivoPorId(url, nombreBase || provincia, "ruta");
}

export async function exportarPorMunicipiosPorId(
  manifiestoId: number,
  provincia: string,
  nombreBase: string = ""
): Promise<void> {
  const url = `/manifiestos/exportar-municipios-por-id/${manifiestoId}/${encodeURIComponent(provincia)}`;
  await descargarArchivoPorId(url, nombreBase || provincia, "municipios");
}

export async function exportarTodasProvinciasPorId(
  manifiestoId: number,
  nombreBase: string = ""
): Promise<void> {
  const url = `/manifiestos/exportar-todas-por-id/${manifiestoId}`;
  const nombreFinal = nombreBase ? nombreBase.replace(".xlsx", "").replace(".xls", "") : String(manifiestoId);
  await descargarArchivoPorId(url, nombreFinal, "manifiesto_todas_provincias");
}


export async function obtenerProvinciaPorId(
  manifiestoId: number,
  provincia: string,
  busqueda: string = "",
  estado: string = "",
  ubicacion: string = ""
): Promise<ParadasResponse> {
  const formData = new FormData();
  formData.append("busqueda", busqueda);
  formData.append("estado", estado);
  formData.append("ubicacion", ubicacion);

  const url = `/manifiestos/${manifiestoId}/provincia/${encodeURIComponent(provincia)}`;
  const response = await api.post<ParadasResponse>(url, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}


export async function compararManifiestos(
  fileGeneral: File,
  fileVentas: File
): Promise<{ manifiesto_id: number; total_filas: number }> {
  const formData = new FormData();
  formData.append("file_general", fileGeneral);
  formData.append("file_ventas", fileVentas);

  const response = await api.post("/manifiestos/comparar-manifiestos", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  return response.data;
}

export async function buscarParadasPorMunicipio(manifiestoId: number, municipio: string): Promise<{ paradas: any[] }> {
  const formData = new FormData();
  formData.append("manifiesto_id", manifiestoId.toString());

  const response = await api.post(`/manifiestos/buscar-por-municipio/${encodeURIComponent(municipio)}`, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}
