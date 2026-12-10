// Descarga de un Excel que llega de la API como blob: todos los módulos
// guardan el archivo de la misma forma.

const TIPO_XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function descargarExcel(datos: any, nombreArchivo: string): void {
  const blob = new Blob([datos], { type: TIPO_XLSX });

  const link = document.createElement("a");
  link.href = window.URL.createObjectURL(blob);
  link.download = nombreArchivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(link.href);
}
