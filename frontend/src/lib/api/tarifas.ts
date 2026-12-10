import { api } from "./client";

// Dos precios (cabecera provincial y resto de municipios) y qué municipio es
// la cabecera de cada provincia. El precio se aplica al calcular las paradas.
export interface Tarifas {
  precio_cabecera: number;
  precio_municipio: number;
  cabeceras: Record<string, string>;
}

export async function obtenerTarifas(): Promise<Tarifas> {
  const response = await api.get("/tarifas");
  return response.data;
}

export async function guardarTarifas(datos: {
  precio_cabecera: number;
  precio_municipio: number;
  cabeceras: { provincia: string; municipio: string }[];
}): Promise<Tarifas> {
  const response = await api.put("/tarifas", datos);
  return response.data;
}
