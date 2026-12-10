import type { ManifiestoEnLista } from "@/lib/api";

/** Número que lleva el manifiesto en el nombre del archivo: "m_12" → 12. */
function numeroDelNombre(manifiesto: ManifiestoEnLista): number {
  return parseInt(manifiesto.nombre_archivo.replace(/\D/g, ""), 10) || 0;
}

/**
 * Manifiestos por el número de su nombre, para que el 2 vaya antes del 10 y no
 * en orden alfabético.
 */
export function ordenarManifiestosPorNumero(
  lista: ManifiestoEnLista[]
): ManifiestoEnLista[] {
  return [...lista].sort((a, b) => numeroDelNombre(a) - numeroDelNombre(b));
}
