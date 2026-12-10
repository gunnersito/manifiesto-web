"use client";

import { Loader2, Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import type { ParadaRuta } from "@/lib/api";

export type Correccion = {
  parada: ParadaRuta;
  direccion: string;
  lat: string;
  lon: string;
  corregida: boolean;
};

/** Ventana para escribir o buscar a mano las coordenadas de una parada. */
export function DialogoCorreccion({
  correccion,
  guardando,
  buscando,
  onDireccion,
  onLat,
  onLon,
  onBuscar,
  onGuardar,
  onDescartar,
  onCerrar,
}: {
  correccion: Correccion | null;
  guardando: boolean;
  buscando: boolean;
  onDireccion: (valor: string) => void;
  onLat: (valor: string) => void;
  onLon: (valor: string) => void;
  onBuscar: () => void;
  onGuardar: () => void;
  onDescartar: () => void;
  onCerrar: () => void;
}) {
  return (
    <Modal
      isOpen={correccion !== null}
      onClose={onCerrar}
      title="Corregir ubicación"
    >
      {correccion && (
        <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <div className="font-medium text-slate-900">
              {correccion.parada.municipio}
            </div>
            <div>{correccion.parada.direccion_original}</div>
          </div>

          <div>
            <label
              htmlFor="correccion-direccion"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Dirección
            </label>
            <div className="flex gap-2">
              <input
                id="correccion-direccion"
                value={correccion.direccion}
                onChange={(evento) => onDireccion(evento.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={onBuscar}
                disabled={buscando}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                {buscando ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Buscar
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Se busca en OpenStreetMap usando el municipio y la provincia.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="correccion-lat"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Latitud
              </label>
              <input
                id="correccion-lat"
                value={correccion.lat}
                onChange={(evento) => onLat(evento.target.value)}
                inputMode="decimal"
                placeholder="22.4136"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="correccion-lon"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Longitud
              </label>
              <input
                id="correccion-lon"
                value={correccion.lon}
                onChange={(evento) => onLon(evento.target.value)}
                inputMode="decimal"
                placeholder="-83.6880"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {correccion.corregida ? (
              <button
                type="button"
                onClick={onDescartar}
                disabled={guardando}
                className="text-xs font-medium text-red-600 hover:underline disabled:opacity-60"
              >
                Quitar corrección
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onCerrar}
                className="rounded-lg px-4 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={onGuardar}
                disabled={guardando}
                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
