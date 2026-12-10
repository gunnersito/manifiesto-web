import { api } from "./client";

// Estados de un HBL: el cambio es del admin, la lectura es de todos.
export async function actualizarEstado(
  hbl: string,
  estado: string
): Promise<{ status: string; hbl: string; estado: string }> {
  const response = await api.post("/manifiestos/estado", { hbl, estado });
  return response.data;
}

export async function actualizarEstadosMasivos(
  hbls: string[],
  estado: string
): Promise<{ status: string; hbls_actualizados: number; estado: string }> {
  const response = await api.post("/manifiestos/estados-masivos", {
    hbls,
    estado,
  });
  return response.data;
}

export interface CambioEstado {
  estado: string;
  // Quién lo cambió solo llega al admin; al invitado no se le envía.
  usuario?: string;
  fecha_hora: string;
}

// Cambios de estado de un HBL, del más reciente al más antiguo.
export async function obtenerHistorial(
  hbl: string,
  limite: number = 50
): Promise<CambioEstado[]> {
  const response = await api.get(
    `/manifiestos/historial/${encodeURIComponent(hbl)}?limite=${limite}`
  );
  return response.data.historial;
}
