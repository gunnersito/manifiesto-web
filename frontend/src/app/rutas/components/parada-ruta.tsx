"use client";

import { MapPin, Package, Pencil, Phone } from "lucide-react";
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
    <li className="flex gap-3 rounded-xl border border-slate-200 p-3">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
        {parada.orden}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="min-w-0 flex-1 truncate font-medium text-slate-900">
            {parada.direccion || "Sin dirección"}
          </p>
          <span className="flex-shrink-0 whitespace-nowrap text-xs font-medium text-slate-500">
            {parada.tramo_km != null ? `${parada.tramo_km} km` : "sin ubicar"}
          </span>
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3" /> {parada.municipio}
          </span>
          <span className="inline-flex items-center gap-1">
            <Package className="h-3 w-3" /> {parada.bultos} bultos ·{" "}
            {parada.hbls.length} HBL
          </span>
          {parada.telefono && (
            <span className="inline-flex items-center gap-1">
              <Phone className="h-3 w-3" /> {parada.telefono}
            </span>
          )}
        </p>
        {parada.destinatario && (
          <p className="mt-0.5 truncate text-xs text-slate-600">
            {parada.destinatario}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <EstadoBadge hbl={parada.hbls[0] ?? parada.clave} estado={parada.estado} />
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
          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-800">
            {parada.tipo === "cabecera" ? "Cabecera" : "Municipio"} ·{" "}
            {usd(parada.precio)} USD
          </span>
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
