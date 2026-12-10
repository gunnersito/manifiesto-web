"use client";

import { AlertCircle, RotateCw } from "lucide-react";

/**
 * Error del servicio de mapas con un botón para repetir la misma consulta.
 *
 * El mensaje es el que devuelve el backend tal cual; aquí solo se le pone el
 * botón de reintentar.
 */
export function CajaErrorMapa({
  mensaje,
  onReintentar,
  reintentando = false,
}: {
  mensaje: string;
  onReintentar: () => void;
  reintentando?: boolean;
}) {
  return (
    <div
      role="alert"
      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
    >
      <span className="flex min-w-0 items-start gap-2">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
        <span>{mensaje}</span>
      </span>
      <button
        type="button"
        onClick={onReintentar}
        disabled={reintentando}
        className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60"
      >
        <RotateCw className={`h-3 w-3 ${reintentando ? "animate-spin" : ""}`} />
        Reintentar
      </button>
    </div>
  );
}
