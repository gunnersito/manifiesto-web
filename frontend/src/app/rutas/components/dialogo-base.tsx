"use client";

import { Loader2, MapPin, Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import type { ResultadoLugar } from "@/lib/api";
import { CajaErrorMapa } from "./caja-error-mapa";

export type NuevaBase = {
  // Presente solo cuando se edita una base que ya existe.
  id?: number;
  // Cuando es true se editan las coordenadas de la cabecera provincial, no
  // una base del catálogo: no tiene nombre ni se guarda como base.
  cabecera?: boolean;
  nombre: string;
  direccion: string;
  lat: string;
  lon: string;
};

/** Ventana para dar de alta o editar una base de salida y elegir sus coordenadas. */
export function DialogoBase({
  nuevaBase,
  resultados,
  respaldo,
  resultadoSel,
  errorBase,
  errorConReintento,
  buscando,
  guardando,
  provincia,
  onNombre,
  onDireccion,
  onLat,
  onLon,
  onBuscar,
  onReintentar,
  onElegir,
  onGuardar,
  onCerrar,
}: {
  nuevaBase: NuevaBase | null;
  resultados: ResultadoLugar[];
  respaldo: boolean;
  resultadoSel: number | null;
  errorBase: string | null;
  errorConReintento: boolean;
  buscando: boolean;
  guardando: boolean;
  provincia: string;
  onNombre: (valor: string) => void;
  onDireccion: (valor: string) => void;
  onLat: (valor: string) => void;
  onLon: (valor: string) => void;
  onBuscar: () => void;
  onReintentar: () => void;
  onElegir: (lugar: ResultadoLugar, indice: number) => void;
  onGuardar: () => void;
  onCerrar: () => void;
}) {
  return (
    <Modal
      isOpen={nuevaBase !== null}
      onClose={onCerrar}
      title={
        nuevaBase?.cabecera
          ? `Cabecera provincial de ${provincia}`
          : nuevaBase?.id != null
          ? "Editar base de salida"
          : "Nueva base de salida"
      }
    >
      {nuevaBase && (
        <div className="space-y-4">
          {nuevaBase.cabecera && (
            <p className="text-xs text-slate-600">
              Es el punto desde el que sale la ruta cuando el repartidor no
              tiene una base asignada. Busca la cabecera en el mapa o escribe
              sus coordenadas a mano.
            </p>
          )}
          {!nuevaBase.cabecera && (
            <div>
              <label
                htmlFor="base-nombre"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Nombre
              </label>
              <input
                id="base-nombre"
                value={nuevaBase.nombre}
                onChange={(evento) => onNombre(evento.target.value)}
                placeholder="Almacén Pinar del Río"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="base-direccion"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Dirección
            </label>
            <div className="flex gap-2">
              <input
                id="base-direccion"
                value={nuevaBase.direccion}
                onChange={(evento) => onDireccion(evento.target.value)}
                placeholder={
                  nuevaBase.cabecera
                    ? `Centro de ${provincia}`
                    : "Calle Martí 120, Pinar del Río"
                }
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
            <p className="mt-1 text-xs text-slate-600">
              Se busca en OpenStreetMap con la provincia del manifiesto. Elige
              el lugar correcto o escribe las coordenadas a mano.
            </p>

            {errorBase &&
              (errorConReintento ? (
                <CajaErrorMapa
                  mensaje={errorBase}
                  onReintentar={onReintentar}
                  reintentando={buscando}
                />
              ) : (
                <p
                  role="alert"
                  className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {errorBase}
                </p>
              ))}

            {resultados.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <p className="text-xs font-medium text-slate-600">
                  {respaldo
                    ? "No apareció la dirección exacta. Estos son los resultados del municipio:"
                    : `${resultados.length} ${
                        resultados.length === 1 ? "resultado" : "resultados"
                      } del mapa:`}
                </p>
                <ul className="max-h-40 space-y-1 overflow-y-auto pr-1">
                  {resultados.map((lugar, indice) => {
                    const elegido = resultadoSel === indice;
                    return (
                      <li key={`${lugar.lat}-${lugar.lon}-${indice}`}>
                        <button
                          type="button"
                          onClick={() => onElegir(lugar, indice)}
                          aria-pressed={elegido}
                          className={`w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                            elegido
                              ? "border-primary bg-primary/5"
                              : "border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <span className="flex items-start gap-2">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 block text-xs font-medium text-slate-800">
                                {lugar.etiqueta}
                              </span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                                <span>
                                  {lugar.lat.toFixed(5)}, {lugar.lon.toFixed(5)}
                                </span>
                                {lugar.aproximado && (
                                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                    Aproximado
                                  </span>
                                )}
                                {lugar.misma_provincia === false && (
                                  <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
                                    Otra provincia
                                  </span>
                                )}
                                {elegido && (
                                  <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                    Elegido
                                  </span>
                                )}
                              </span>
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {resultadoSel !== null && resultados[resultadoSel]?.aproximado && (
                  <p className="text-[11px] text-amber-700">
                    Es el centro del municipio, no la dirección exacta: la ruta
                    saldrá de ahí.
                  </p>
                )}
                {resultadoSel !== null &&
                  resultados[resultadoSel]?.misma_provincia === false && (
                    <p
                      role="alert"
                      className="rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800"
                    >
                      Ese lugar está en {resultados[resultadoSel].provincia}, no en{" "}
                      {provincia}: la ruta saldría de otra provincia. Al guardar se
                      te pedirá confirmación.
                    </p>
                  )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="base-lat"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Latitud
              </label>
              <input
                id="base-lat"
                value={nuevaBase.lat}
                onChange={(evento) => onLat(evento.target.value)}
                inputMode="decimal"
                placeholder="22.4136"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="base-lon"
                className="mb-1 block text-sm font-medium text-slate-700"
              >
                Longitud
              </label>
              <input
                id="base-lon"
                value={nuevaBase.lon}
                onChange={(evento) => onLon(evento.target.value)}
                inputMode="decimal"
                placeholder="-83.6880"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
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
              {nuevaBase.cabecera
                ? "Guardar cabecera"
                : nuevaBase.id != null
                ? "Guardar cambios"
                : "Guardar"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
