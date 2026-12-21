"use client";

import {
  Copy,
  Download,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Warehouse,
  X,
} from "lucide-react";
import { kg, usd } from "@/lib/formato";
import type {
  ParadaRuta,
  ProgresoGeocodificacion,
  PuntoPartida,
  ResumenRutas,
  RutaRepartidor,
} from "@/lib/api";
import { CajaErrorMapa } from "./caja-error-mapa";
import { ParadaRutaItem } from "./parada-ruta";

/**
 * Columna derecha de Rutas: la ruta calculada del repartidor, con su punto de
 * salida, sus totales, la búsqueda y la lista de paradas.
 */
export function PanelRuta({
  provincia,
  repartidorSel,
  ruta,
  puntos,
  resumen,
  isAdmin,
  cargandoRuta,
  geocodificando,
  progreso,
  exportandoRuta,
  busquedaRuta,
  paradasFiltradas,
  paradasSinUbicar,
  errorCoordenadas,
  onBusqueda,
  onCopiar,
  onExportar,
  onPrepararCoordenadas,
  onReintentarCoordenadas,
  onCambiarSalida,
  onNuevaBase,
  onEditarBase,
  onEditarCabecera,
  onBorrarBase,
  onCorregir,
}: {
  provincia: string;
  repartidorSel: string;
  ruta: RutaRepartidor | null;
  puntos: PuntoPartida[];
  resumen: ResumenRutas;
  isAdmin: boolean;
  cargandoRuta: boolean;
  geocodificando: boolean;
  progreso: ProgresoGeocodificacion | null;
  exportandoRuta: boolean;
  busquedaRuta: string;
  paradasFiltradas: ParadaRuta[];
  paradasSinUbicar: number;
  errorCoordenadas: string | null;
  onBusqueda: (valor: string) => void;
  onCopiar: () => void;
  onExportar: () => void;
  onPrepararCoordenadas: () => void;
  onReintentarCoordenadas: () => void;
  onCambiarSalida: (valor: string) => void;
  onNuevaBase: () => void;
  onEditarBase: (puntoId: number) => void;
  onEditarCabecera: () => void;
  onBorrarBase: (puntoId: number) => void;
  onCorregir: (parada: ParadaRuta) => void;
}) {
  const pendientesGeocodificar = resumen.pendientes_geocodificar ?? 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {repartidorSel ? `Ruta de ${repartidorSel}` : "Ruta del repartidor"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {ruta?.origen?.tipo === "base"
                ? `Arranca en la base de salida ${
                    ruta.origen.etiqueta
                      ? `«${ruta.origen.etiqueta}»`
                      : "del repartidor"
                  }${
                    ruta.origen.direccion
                      ? ` (${ruta.origen.direccion})`
                      : ""
                  } y encadena las paradas más cercanas. Los kilómetros acumulados se cuentan desde ese punto.`
                : ruta?.origen?.tipo === "primera_parada"
                ? "No hay base ni cabecera ubicadas: arranca en la primera parada y encadena el resto por cercanía. Los kilómetros acumulados se cuentan desde ese punto."
                : `Arranca en la cabecera provincial de ${provincia} y encadena las paradas más cercanas. Los kilómetros acumulados se cuentan desde ese punto.`}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 font-medium text-slate-600">
                <Warehouse className="h-3.5 w-3.5" /> Punto de salida
              </span>
              <select
                aria-label="Punto de salida"
                value={
                  ruta?.origen?.tipo === "base" && ruta.origen.punto_id
                    ? String(ruta.origen.punto_id)
                    : ""
                }
                onChange={(evento) => onCambiarSalida(evento.target.value)}
                disabled={!isAdmin || !repartidorSel}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 focus:border-primary focus:outline-none disabled:opacity-60"
              >
                <option value="">Cabecera de {provincia}</option>
                {puntos.map((punto) => (
                  <option key={punto.id} value={punto.id}>
                    {punto.nombre}
                  </option>
                ))}
              </select>
              {isAdmin && repartidorSel && (
                <button
                  type="button"
                  onClick={onNuevaBase}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Nueva base
                </button>
              )}
              {isAdmin && repartidorSel && (
                ruta?.origen?.tipo === "base" && ruta.origen.punto_id ? (
                  <button
                    type="button"
                    onClick={() => onEditarBase(ruta.origen!.punto_id!)}
                    title="Cambiar nombre, dirección y coordenadas de la base"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Editar base
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onEditarCabecera}
                    disabled={!ruta}
                    title={`Cambiar las coordenadas de la cabecera provincial de ${provincia}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-white"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Editar cabecera
                  </button>
                )
              )}
              {isAdmin && ruta?.origen?.tipo === "base" && ruta.origen.punto_id && (
                <button
                  type="button"
                  onClick={() => onBorrarBase(ruta.origen!.punto_id!)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Borrar base
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {ruta && ruta.paradas.length > 0 && (
              <button
                type="button"
                onClick={onCopiar}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Copy className="h-4 w-4" />
                Copiar para WhatsApp
              </button>
            )}
            {ruta && ruta.paradas.length > 0 && (
              <button
                type="button"
                onClick={onExportar}
                disabled={exportandoRuta}
                className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                {exportandoRuta ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Exportar a Excel
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={onPrepararCoordenadas}
                disabled={geocodificando}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
              >
                {geocodificando ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MapPin className="h-4 w-4" />
                )}
                {geocodificando ? "Ubicando direcciones..." : "Preparar coordenadas"}
              </button>
            )}
          </div>
        </div>

        {(pendientesGeocodificar > 0 || (resumen.fallidas ?? 0) > 0) && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {pendientesGeocodificar > 0
              ? `${pendientesGeocodificar} dirección(es) sin consultar todavía.`
              : ""}{" "}
            {resumen.fallidas > 0
              ? `${resumen.fallidas} dirección(es) que el mapa no encontró: se ordenan por su municipio.`
              : ""}
          </p>
        )}

        {progreso && geocodificando && (
          <p className="mt-2 text-xs text-slate-500">
            {progreso.procesadas} consultadas en la última tanda ·{" "}
            {progreso.pendientes} pendientes
          </p>
        )}

        {errorCoordenadas && (
          <CajaErrorMapa
            mensaje={errorCoordenadas}
            onReintentar={onReintentarCoordenadas}
            reintentando={geocodificando}
          />
        )}

        {ruta && ruta.paradas.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {ruta.total_paradas} paradas
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {ruta.total_bultos} bultos
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">
              {kg(ruta.total_peso)}
            </span>
            <span className="rounded-full bg-primary/10 px-3 py-1 font-semibold text-primary">
              ≈ {ruta.distancia_km} km
            </span>
            <span className="rounded-full bg-emerald-100 px-3 py-1 font-semibold text-emerald-800">
              {usd(ruta.total_importe)} USD
            </span>
            <span className="rounded-full bg-emerald-100 px-3 py-1 font-medium text-emerald-800">
              A pagar (entregadas): {usd(ruta.importe_entregadas)} USD
            </span>
            {ruta.aproximadas > 0 && (
              <span className="rounded-full bg-amber-100 px-3 py-1 font-medium text-amber-800">
                {ruta.aproximadas} aproximada(s)
              </span>
            )}
            {paradasSinUbicar > 0 && (
              <span className="rounded-full bg-red-100 px-3 py-1 font-medium text-red-700">
                {paradasSinUbicar} sin ubicar
              </span>
            )}
            {resumen.corregidas > 0 && (
              <span className="rounded-full bg-sky-100 px-3 py-1 font-medium text-sky-800">
                {resumen.corregidas} corregida(s) a mano
              </span>
            )}
          </div>
        )}
      </div>

      <div className="p-6">
        {cargandoRuta && (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Calculando la ruta...
          </div>
        )}

        {!cargandoRuta && !repartidorSel && (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            Asigna municipios a un repartidor para ver su ruta.
          </div>
        )}

        {!cargandoRuta && repartidorSel && ruta && ruta.paradas.length === 0 && (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            {ruta.mensaje ?? "Este repartidor no tiene paradas pendientes en la provincia."}
          </div>
        )}

        {!cargandoRuta && ruta && ruta.paradas.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={busquedaRuta}
                onChange={(evento) => onBusqueda(evento.target.value)}
                placeholder="Buscar en la ruta: municipio, dirección, remitente, destinatario, teléfono o HBL"
                aria-label="Buscar en la ruta"
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none"
              />
              {busquedaRuta && (
                <button
                  type="button"
                  onClick={() => onBusqueda("")}
                  aria-label="Quitar la búsqueda"
                  title="Quitar la búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {busquedaRuta.trim() && (
              <span className="text-xs text-slate-500">
                {paradasFiltradas.length} de {ruta.paradas.length} paradas
              </span>
            )}
          </div>
        )}

        {!cargandoRuta && ruta && ruta.paradas.length > 0 && paradasFiltradas.length === 0 && (
          <div className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            Ninguna parada coincide con «{busquedaRuta.trim()}».{" "}
            <button
              type="button"
              onClick={() => onBusqueda("")}
              className="font-medium text-primary hover:underline"
            >
              Ver la ruta completa
            </button>
          </div>
        )}

        {!cargandoRuta && ruta && ruta.paradas.length > 0 && paradasFiltradas.length > 0 && (
          <ol className="space-y-2">
            {paradasFiltradas.map((parada) => (
              <ParadaRutaItem
                key={parada.clave}
                parada={parada}
                isAdmin={isAdmin}
                onCorregir={onCorregir}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
