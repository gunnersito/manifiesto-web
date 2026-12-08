"use client";

import { useCallback, useEffect, useState } from "react";
import { useManifiesto } from "@/contexts/ManifiestoContext";
import { toast } from "sonner";
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  MapPin,
  Package,
  Truck,
} from "lucide-react";
import {
  descargarMiRutaExcel,
  obtenerMiPerfilRepartidor,
  obtenerMiRuta,
  obtenerMiRutaProvincia,
  type MiRuta,
  type ProvinciaMiRuta,
  type RutaRepartidor,
} from "@/lib/api";

const usd = (valor: number) => `$${(valor || 0).toFixed(2)}`;

function claseDeEstado(estado: string) {
  if (estado === "Entregada") return "bg-emerald-50 text-emerald-700";
  if (estado === "Devuelto Almacén") return "bg-amber-50 text-amber-700";
  return "bg-slate-100 text-slate-700";
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center">
      <AlertCircle className="mx-auto mb-3 h-8 w-8 text-slate-400" />
      <p className="text-slate-600">{children}</p>
    </div>
  );
}

export default function MiRutaPage() {
  const { manifiestoId, metadata } = useManifiesto();

  const [repartidor, setRepartidor] = useState("");
  const [miRuta, setMiRuta] = useState<MiRuta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Provincia desplegada y su ruta ordenada.
  const [abierta, setAbierta] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<RutaRepartidor | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [descargando, setDescargando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!manifiestoId) {
      setCargando(false);
      return;
    }
    setCargando(true);
    setError(null);
    try {
      const [perfil, datos] = await Promise.all([
        obtenerMiPerfilRepartidor(),
        obtenerMiRuta(manifiestoId),
      ]);
      setRepartidor(perfil.repartidor);
      setMiRuta(datos);
    } catch (err: any) {
      // 403: la cuenta no tiene repartidor vinculado (o se le borró).
      setMiRuta(null);
      setError(
        err?.response?.data?.detail || "No se pudo cargar tu ruta de reparto."
      );
    } finally {
      setCargando(false);
    }
  }, [manifiestoId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Al cambiar de manifiesto se cierra lo que estuviera desplegado.
  useEffect(() => {
    setAbierta(null);
    setDetalle(null);
  }, [manifiestoId]);

  const verParadas = async (provincia: string) => {
    if (abierta === provincia) {
      setAbierta(null);
      setDetalle(null);
      return;
    }
    setAbierta(provincia);
    setDetalle(null);
    if (!manifiestoId) return;

    setCargandoDetalle(true);
    try {
      setDetalle(await obtenerMiRutaProvincia(manifiestoId, provincia));
    } catch {
      toast.error("No se pudieron cargar las paradas de esa provincia.");
      setAbierta(null);
    } finally {
      setCargandoDetalle(false);
    }
  };

  const descargar = async (provincia: string) => {
    if (!manifiestoId) return;
    setDescargando(provincia);
    try {
      await descargarMiRutaExcel(manifiestoId, provincia);
      toast.success(`Excel de ${provincia} descargado.`);
    } catch {
      toast.error("No se pudo descargar el Excel de la ruta.");
    } finally {
      setDescargando(null);
    }
  };

  if (!manifiestoId && !cargando) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-10">
        <Aviso>
          Elige un manifiesto en el menú lateral para ver tus provincias,
          paradas y bultos.
        </Aviso>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <header className="mb-6 flex items-center gap-3">
        <div className="rounded-full bg-primary/10 p-3">
          <Truck className="h-6 w-6 text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900">Mi ruta</h1>
          <p className="truncate text-sm text-slate-500">
            {repartidor ? (
              <>
                Repartidor: <b className="text-slate-700">{repartidor}</b>
              </>
            ) : (
              "Tus provincias, paradas y bultos"
            )}
            {metadata ? ` · ${metadata.nombre_archivo}` : ""}
          </p>
        </div>
      </header>

      {cargando ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando tu ruta…
        </div>
      ) : error ? (
        <Aviso>{error}</Aviso>
      ) : !miRuta || miRuta.provincias.length === 0 ? (
        <Aviso>
          Todavía no tienes provincias asignadas en este manifiesto. Si crees
          que es un error, habla con quien reparte el trabajo.
        </Aviso>
      ) : (
        <>
          {/* Totales de todo lo asignado en el manifiesto */}
          <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { etiqueta: "Paradas", valor: miRuta.totales.paradas },
              { etiqueta: "HBL", valor: miRuta.totales.hbls },
              { etiqueta: "Bultos", valor: miRuta.totales.bultos },
              { etiqueta: "Pendientes", valor: miRuta.totales.pendientes },
              {
                etiqueta: "A pagar (entregadas)",
                valor: usd(miRuta.totales.importe_entregadas),
              },
            ].map((dato) => (
              <div
                key={dato.etiqueta}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {dato.etiqueta}
                </div>
                <div className="mt-1 text-xl font-bold text-slate-900">
                  {dato.valor}
                </div>
              </div>
            ))}
          </section>

          <div className="space-y-4">
            {miRuta.provincias.map((provincia) => (
              <ProvinciaCard
                key={provincia.provincia}
                provincia={provincia}
                abierta={abierta === provincia.provincia}
                detalle={
                  abierta === provincia.provincia ? detalle : null
                }
                cargandoDetalle={
                  abierta === provincia.provincia && cargandoDetalle
                }
                descargando={descargando === provincia.provincia}
                onVerParadas={() => verParadas(provincia.provincia)}
                onDescargar={() => descargar(provincia.provincia)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ProvinciaCard({
  provincia,
  abierta,
  detalle,
  cargandoDetalle,
  descargando,
  onVerParadas,
  onDescargar,
}: {
  provincia: ProvinciaMiRuta;
  abierta: boolean;
  detalle: RutaRepartidor | null;
  cargandoDetalle: boolean;
  descargando: boolean;
  onVerParadas: () => void;
  onDescargar: () => void;
}) {
  const metricas = [
    { etiqueta: "Paradas", valor: provincia.paradas },
    { etiqueta: "HBL", valor: provincia.hbls },
    { etiqueta: "Bultos", valor: provincia.bultos },
    { etiqueta: "Peso", valor: `${provincia.peso.toFixed(1)} kg` },
    { etiqueta: "A pagar", valor: usd(provincia.importe_entregadas) },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start gap-3 border-b border-slate-100 p-5">
        <MapPin className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-slate-900">
            {provincia.provincia}
          </h2>
          <p className="text-sm text-slate-500">
            {provincia.municipios.join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onVerParadas}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            aria-expanded={abierta}
          >
            <Package className="h-4 w-4" />
            {abierta ? "Ocultar paradas" : "Ver paradas"}
            {abierta ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onDescargar}
            disabled={descargando}
            className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {descargando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Descargar Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-slate-100 border-b border-slate-100 sm:grid-cols-5 sm:divide-x">
        {metricas.map((metrica) => (
          <div key={metrica.etiqueta} className="px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {metrica.etiqueta}
            </div>
            <div className="text-sm font-bold text-slate-900">
              {metrica.valor}
            </div>
          </div>
        ))}
      </div>

      {abierta && (
        <div className="p-4">
          {cargandoDetalle ? (
            <div className="flex items-center justify-center py-8 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Calculando el
              orden de visita…
            </div>
          ) : !detalle || detalle.paradas.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No hay paradas para esta provincia en este manifiesto.
            </p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                {detalle.origen?.etiqueta && (
                  <span>
                    {detalle.origen.tipo === "primera_parada"
                      ? "Empiezas en la primera parada"
                      : `Sales de ${detalle.origen.etiqueta}`}
                  </span>
                )}
                <span>{detalle.distancia_km.toFixed(1)} km de recorrido</span>
                <span>
                  {detalle.paradas_entregadas} entregada(s) ·{" "}
                  {usd(detalle.importe_entregadas)} a pagar
                </span>
              </div>

              <ol className="space-y-2">
                {detalle.paradas.map((parada) => (
                  <li
                    key={parada.clave}
                    className="rounded-xl border border-slate-200 p-3"
                  >
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                        {parada.orden}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-900">
                            {parada.direccion}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${claseDeEstado(
                              parada.estado
                            )}`}
                          >
                            {parada.estado}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {parada.municipio}
                          {parada.destinatario
                            ? ` · ${parada.destinatario}`
                            : ""}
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
                      </div>
                      <div className="flex-shrink-0 text-right">
                        <div className="text-sm font-semibold text-slate-900">
                          {parada.bultos} bulto{parada.bultos === 1 ? "" : "s"}
                        </div>
                        <div className="text-xs text-slate-500">
                          {usd(parada.precio)}
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </section>
  );
}
