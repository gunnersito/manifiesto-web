import { ORDEN_PROVINCIAS } from "@/lib/provincias";
import type { RutaRepartidor } from "@/lib/api";

// Guarda la última provincia y el último repartidor abiertos en Rutas.
export const CLAVE_PROVINCIA = "rutas-provincia";
export const CLAVE_REPARTIDOR = "rutas-repartidor";

// Provincias en el mismo orden geográfico que el resto de la app.
export function ordenarProvincias(lista: string[]) {
  return [...lista].sort((a, b) => {
    const ia = ORDEN_PROVINCIAS.indexOf(a.toUpperCase());
    const ib = ORDEN_PROVINCIAS.indexOf(b.toUpperCase());
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

// Búsqueda dentro de la ruta: sin mayúsculas ni tildes, para que «rio»
// encuentre «Río» y «jose» a «José».
export function normalizarTexto(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

// Datos del mensaje que no vienen de la ruta: el manifiesto y el día. Sin
// ellos, dos mensajes de días distintos se confunden en el mismo grupo.
export interface DatosMensaje {
  manifiesto?: string | null;
  fecha?: Date;
}

// dd/mm/aaaa, igual en todos los navegadores, sin depender de su idioma.
function fechaCorta(fecha: Date): string {
  const dia = String(fecha.getDate()).padStart(2, "0");
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${fecha.getFullYear()}`;
}

// Texto plano para pegar en WhatsApp: una parada por bloque, con teléfono y
// enlace al mapa cuando hay coordenadas.
export function rutaComoTexto(
  ruta: RutaRepartidor,
  provincia: string,
  datos: DatosMensaje = {}
): string {
  const lineas = [`*Ruta de ${ruta.repartidor}* · ${provincia}`];
  // Segunda línea con el manifiesto y el día, para saber de qué viaje es.
  const pie = [
    datos.manifiesto,
    datos.fecha ? fechaCorta(datos.fecha) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (pie) lineas.push(pie);
  const origen = ruta.origen;
  if (origen?.tipo === "base") {
    lineas.push(
      `Sale de ${origen.etiqueta || "la base"}${
        origen.direccion ? ` (${origen.direccion})` : ""
      }`
    );
  } else if (origen?.tipo === "primera_parada") {
    lineas.push("Sale de la primera parada (sin base ubicada)");
  } else {
    lineas.push(`Sale de la cabecera de ${provincia}`);
  }
  lineas.push(
    `${ruta.total_paradas} paradas · ${ruta.total_bultos} bultos · ` +
      `${ruta.total_peso} kg · ≈ ${ruta.distancia_km} km`
  );

  for (const parada of ruta.paradas) {
    const km = parada.tramo_km != null ? ` · ${parada.tramo_km} km` : "";
    lineas.push("");
    lineas.push(
      `${parada.orden}. ${parada.direccion || "Sin dirección"}${
        parada.municipio ? `, ${parada.municipio}` : ""
      }${km}`
    );
    const datos = [`${parada.bultos} bultos`];
    if (parada.destinatario) datos.push(parada.destinatario);
    if (parada.telefono) datos.push(`Tel. ${parada.telefono}`);
    lineas.push(`   ${datos.join(" · ")}`);
    if (parada.hbls.length > 0) lineas.push(`   HBL: ${parada.hbls.join(", ")}`);
    if (parada.lat != null && parada.lon != null) {
      lineas.push(`   https://www.google.com/maps?q=${parada.lat},${parada.lon}`);
    }
  }

  return lineas.join("\n");
}

// Varias provincias en un solo mensaje, separadas por una línea para que se
// distingan al pegar en WhatsApp.
export function rutaCompletaComoTexto(
  rutas: { provincia: string; ruta: RutaRepartidor }[],
  datos: DatosMensaje = {}
): string {
  return rutas
    .map(({ provincia, ruta }) => rutaComoTexto(ruta, provincia, datos))
    .join("\n\n──────────\n\n");
}

// Compartir con la hoja del sistema: el repartidor elige WhatsApp y no tiene
// que pegar nada. No se usa un enlace wa.me porque corta el texto largo.
export type ResultadoCompartir = "compartido" | "cancelado" | "no-disponible";

// La hoja existe en móviles; casi todos los navegadores de escritorio no la
// tienen, y ahí se copia el texto como antes.
export function puedeCompartir(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

export async function compartirTexto(
  titulo: string,
  texto: string
): Promise<ResultadoCompartir> {
  if (!puedeCompartir()) return "no-disponible";
  try {
    await navigator.share({ title: titulo, text: texto });
    return "compartido";
  } catch (err) {
    // Cerrar la hoja sin elegir destino no es un error que haya que avisar.
    if (err instanceof DOMException && err.name === "AbortError") {
      return "cancelado";
    }
    return "no-disponible";
  }
}

// La API moderna del portapapeles falla fuera de https o si el navegador la
// bloquea; en ese caso se usa el método clásico con un textarea oculto.
export async function copiarAlPortapapeles(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Se intenta el método clásico justo debajo.
  }

  const area = document.createElement("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let copiado = false;
  try {
    copiado = document.execCommand("copy");
  } catch {
    copiado = false;
  }
  document.body.removeChild(area);
  return copiado;
}
