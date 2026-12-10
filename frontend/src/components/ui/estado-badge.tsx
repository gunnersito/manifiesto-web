"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { actualizarEstado } from "@/lib/api";

/** Estados que puede tener un HBL, en el orden en que se ofrecen. */
export const ESTADOS = [
  "Pendiente",
  "Despachada",
  "Devuelto Almacén",
  "Entregada",
] as const;

/** Colores de cada estado: los mismos en toda la web. */
export const COLORES_ESTADO: Record<string, string> = {
  Pendiente: "bg-slate-100 text-slate-700 border-slate-200",
  Despachada: "bg-primary/10 text-primary border-primary/20",
  "Devuelto Almacén": "bg-red-100 text-red-700 border-red-200",
  Entregada: "bg-green-100 text-green-700 border-green-200",
};

/**
 * Etiqueta del estado de un HBL.
 *
 * Con `editable` se pinta un selector que guarda el cambio en el servidor.
 * El cambio de estado es solo del admin, así que las pantallas lo activan
 * únicamente para ese rol; el resto ve la etiqueta.
 */
export function EstadoBadge({
  hbl,
  estado,
  editable = false,
  tamano = "md",
  onCambio,
}: {
  hbl: string;
  estado?: string | null;
  editable?: boolean;
  tamano?: "xs" | "md";
  onCambio?: (nuevo: string) => void;
}) {
  const [valor, setValor] = useState(estado || "Pendiente");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (estado) setValor(estado);
  }, [estado]);

  const color = COLORES_ESTADO[valor] || COLORES_ESTADO.Pendiente;
  const tipo = tamano === "xs" ? "text-[10px] px-2 py-1.5" : "text-xs px-2 py-1";

  if (!editable) {
    return (
      <span
        className={`inline-flex items-center rounded-full border font-medium ${tipo} ${color}`}
      >
        {valor}
      </span>
    );
  }

  const cambiar = async (nuevo: string) => {
    if (nuevo === valor) return;
    const anterior = valor;
    setValor(nuevo);
    setGuardando(true);
    try {
      await actualizarEstado(hbl, nuevo);
      onCambio?.(nuevo);
    } catch (err: any) {
      setValor(anterior);
      toast.error(
        `No se pudo cambiar el estado: ${
          err.response?.data?.detail || err.message
        }`
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="relative inline-flex items-center gap-1">
      {guardando && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
      <select
        value={valor}
        onChange={(e) => cambiar(e.target.value)}
        disabled={guardando}
        aria-label={`Estado del HBL ${hbl}`}
        className={`cursor-pointer appearance-none rounded-full border pr-6 font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60 ${tipo} ${color}`}
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`,
          backgroundRepeat: "no-repeat",
          backgroundPosition: "right 6px center",
        }}
      >
        {ESTADOS.map((e) => (
          <option key={e} value={e}>
            {e}
          </option>
        ))}
      </select>
    </div>
  );
}
