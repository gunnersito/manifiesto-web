"use client";

import { Pencil } from "lucide-react";
import { EstadoBadge } from "@/components/ui/estado-badge";
import { usd } from "@/lib/formato";
import type { ParadaRuta } from "@/lib/api";

/** Una parada de la ruta ya calculada, con sus datos y sus avisos. */
export function ParadaRutaItem({
  parada,
  isAdmin,
  onCorregir,
}: {
  parada: ParadaRuta;
  isAdmin: boolean;
  onCorregir: (parada: ParadaRuta) => void;
}) {
  return (
    <li className="flex gap-3 rounded-xl border border-slate-200/80 p-3">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
        {parada.orden}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 truncate font-medium text-slate-900">
            {parada.direccion || "Sin dirección"}
          </p>
          {/* El municipio va resaltado para no confundirlo con los nombres de
              remitente y destinatario. */}
          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
            {parada.municipio}
          </span>
          <EstadoBadge hbl={parada.hbls[0] ?? parada.clave} estado={parada.estado} />
        </div>
        <div className="truncate text-xs text-slate-600">
          Remitente: {parada.remitente || "—"}
        </div>
        <div className="truncate text-xs text-slate-600">
          Destinatario: {parada.destinatario || "—"}
          {parada.telefono ? ` · ${parada.telefono}` : ""}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {parada.hbls.map((hbl) => (
            <span
              key={hbl}
              className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
            >
              {hbl}
            </span>
          ))}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <span className="mr-1 whitespace-nowrap text-xs font-medium text-slate-600">
            {parada.tramo_km != null ? `${parada.tramo_km} km` : "sin ubicar"} ·{" "}
            {parada.bultos} bultos
          </span>
          {parada.precision === "municipio" && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">
              Ubicación aproximada
            </span>
          )}
          {parada.precision === "manual" && (
            <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800">
              Corregida a mano
            </span>
          )}
          {parada.precision === null && (
            <span className="inline-flex items-center rounded-full border border-red-200 bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
              Sin coordenadas
            </span>
          )}
          {parada.precio != null && (
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800">
              {parada.tipo === "cabecera" ? "Cabecera" : "Municipio"} ·{" "}
              {usd(parada.precio)} USD
            </span>
          )}
        </div>
      </div>
      {isAdmin && (
        <button
          type="button"
          onClick={() => onCorregir(parada)}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-primary"
          aria-label={`Corregir ubicación de ${parada.direccion_original}`}
          title="Corregir ubicación"
        >
          <Pencil className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}
