"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useManifiesto } from "@/contexts/ManifiestoContext";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Share2,
  Truck,
  X,
} from "lucide-react";
import {
  actualizarEstadoRepartidor,
  descargarMiRutaCompletaExcel,
  descargarMiRutaExcel,
  obtenerMiPerfilRepartidor,
  obtenerMiRuta,
  obtenerMiRutaProvincia,
  type EstadoRepartidor,
  type MiRuta,
  type ParadaRuta,
  type ProvinciaMiRuta,
  type RutaRepartidor,
} from "@/lib/api";
import { kg, usd } from "@/lib/formato";
import {
  compartirTexto,
  copiarAlPortapapeles,
  normalizarTexto,
  rutaComoTexto,
  rutaCompletaComoTexto,
} from "@/app/rutas/components/utils";
import { Aviso } from "@/components/ui/aviso";
import { PageHeader } from "@/components/ui/page-header";
import {
  FilaMetricas,
  TarjetaMetrica,
} from "@/components/ui/tarjeta-metrica";
import {
  ESTADOS_REPARTIDOR,
  EstadoBadge,
} from "@/components/ui/estado-badge";

export default function MiRutaPage() {
  const { manifiestoId, metadata } = useManifiesto();

  const [repartidor, setRepartidor] = useState("");
  const [miRuta, setMiRuta] = useState<MiRuta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Provincia desplegada y su ruta ordenada.
  const [abierta, setAbierta] = useState<string | null>(null);
  const [detalles, setDetalles] = useState<Record<string, RutaRepartidor>>({});
  const [cargandoDetalle, setCargandoDetalle] = useState<string | null>(null);
  const [descargando, setDescargando] = useState<string | null>(null);
  const [descargandoTodo, setDescargandoTodo] = useState(false);
  const [copiando, setCopiando] = useState<string | null>(null);
  const [compartiendoTodo, setCompartiendoTodo] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  // Momento de la última carga buena, para no refrescar dos veces seguidas.
  const ultimaCarga = useRef(0);
  // Hay una actualización en marcha (la del botón o la de volver a la pestaña).
  const refrescando = useRef(false);

  // Búsqueda por HBL, remitente o destinatario en todas las provincias.
  const [busqueda, setBusqueda] = useState("");
  const [cargandoBusqueda, setCargandoBusqueda] = useState(false);

  // `conCargando` decide si se tapa la pantalla con el aviso de carga (primera
  // vez) o si solo se refresca por detrás, sin quitar lo que ya se ve. Si la
  // petición no responde a tiempo, se da por fallida: así el botón no se queda
  // en «Actualizando…» para siempre.
  const cargar = useCallback(
    async (conCargando = true) => {
      if (!manifiestoId) {
        setCargando(false);
        return false;
      }
      if (conCargando) setCargando(true);
      setError(null);
      try {
        const [perfil, datos] = await conTiempoLimite(
          Promise.all([obtenerMiPerfilRepartidor(), obtenerMiRuta(manifiestoId)]),
          TIEMPO_MAXIMO_CARGA
        );
        setRepartidor(perfil.repartidor);
        setMiRuta(datos);
        ultimaCarga.current = Date.now();
        return true;
      } catch (err: any) {
        // Un fallo al refrescar por detrás no borra la ruta que ya se ve: se
        // avisa y se deja lo que había. Solo la primera carga llena la pantalla
        // de error.
        if (conCargando) {
          // 403: la cuenta no tiene repartidor vinculado (o se le borró).
          setMiRuta(null);
          setError(
            err?.response?.data?.detail ||
              "No se pudo cargar tu ruta de reparto."
          );
        }
        return false;
      } finally {
        setCargando(false);
      }
    },
    [manifiestoId]
  );

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Vuelve a pedir la ruta y olvida las paradas ya cargadas: quien reparte
  // pudo cambiar el trabajo, y el texto de WhatsApp tiene que salir con lo de
  // ahora, no con lo que había al abrir la pantalla. Solo el botón muestra el
  // aviso de «Actualizando…»; el refresco al volver a la pestaña es callado.
  const actualizar = useCallback(
    async (avisar: boolean) => {
      if (!manifiestoId || refrescando.current) return;
      refrescando.current = true;
      if (avisar) setActualizando(true);
      try {
        setDetalles({});
        setAbierta(null);
        const bien = await cargar(false);
        if (!avisar) return;
        toast[bien ? "success" : "error"](
          bien
            ? "Ruta actualizada: ya ves tus paradas de ahora."
            : "No se pudo actualizar la ruta. Vuelve a intentarlo."
        );
      } finally {
        refrescando.current = false;
        if (avisar) setActualizando(false);
      }
    },
    [manifiestoId, cargar]
  );

  // Al volver a la pestaña se refresca solo si pasó un minuto largo: el
  // repartidor no tiene que acordarse de pulsar «Actualizar».
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - ultimaCarga.current < 60_000) return;
      void actualizar(false);
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [actualizar]);

  // Al cambiar de manifiesto se cierra lo que estuviera desplegado y se
  // borran las paradas ya cargadas: son de otro manifiesto.
  useEffect(() => {
    setAbierta(null);
    setDetalles({});
    setBusqueda("");
  }, [manifiestoId]);

  const cargarProvincia = useCallback(
    async (provincia: string) => {
      if (!manifiestoId) return false;
      setCargandoDetalle(provincia);
      try {
        const datos = await obtenerMiRutaProvincia(manifiestoId, provincia);
        setDetalles((previos) => ({ ...previos, [provincia]: datos }));
        return true;
      } catch {
        toast.error("No se pudieron cargar las paradas de esa provincia.");
        return false;
      } finally {
        setCargandoDetalle(null);
      }
    },
    [manifiestoId]
  );

  // El repartidor marca un HBL desde su ruta. Primero se guarda y después se
  // refrescan los totales de la ruta y la provincia, para que lo que se ve
  // cuadre con lo guardado.
  const cambiarEstadoHbl = useCallback(
    async (provincia: string, hbl: string, estado: string) => {
      if (!manifiestoId) return;
      await actualizarEstadoRepartidor(
        manifiestoId,
        hbl,
        estado as EstadoRepartidor
      );
      toast.success(`${hbl}: ${estado}.`);
      try {
        const [bien, detalle] = await Promise.all([
          cargar(false),
          obtenerMiRutaProvincia(manifiestoId, provincia),
        ]);
        setDetalles((previos) => ({ ...previos, [provincia]: detalle }));
        if (!bien) {
          toast.error(
            "El estado se guardó, pero no se pudo refrescar la ruta."
          );
        }
      } catch {
        toast.error("El estado se guardó, pero no se pudo refrescar la ruta.");
      }
    },
    [manifiestoId, cargar]
  );

  const verParadas = async (provincia: string) => {
    if (abierta === provincia) {
      setAbierta(null);
      return;
    }
    setAbierta(provincia);
    if (detalles[provincia]) return;
    if (!(await cargarProvincia(provincia))) setAbierta(null);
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

  // Todas las provincias asignadas en un solo Excel, desde la pantalla donde
  // el repartidor ve su trabajo.
  const descargarTodo = async () => {
    if (!manifiestoId) return;
    setDescargandoTodo(true);
    try {
      await descargarMiRutaCompletaExcel(manifiestoId);
      toast.success("Excel con todas tus provincias descargado.");
    } catch (err: unknown) {
      const estado = (err as { response?: { status?: number } }).response?.status;
      toast.error(
        estado === 404
          ? "No tienes provincias asignadas en este manifiesto."
          : "No se pudo descargar el Excel de tus provincias."
      );
    } finally {
      setDescargandoTodo(false);
    }
  };

  // Manifiesto y día que van en el texto copiado: el repartidor puede pegar
  // varios mensajes en el mismo grupo y así sabe cuál es el de hoy.
  const datosDelMensaje = useCallback(
    () => ({ manifiesto: metadata?.nombre_archivo ?? null, fecha: new Date() }),
    [metadata]
  );

  // Copia la ruta de una provincia como texto para pegarla en WhatsApp. Si
  // sus paradas aún no se cargaron, se piden ahora: el repartidor no tiene que
  // abrir «Ver paradas» antes.
  const copiar = async (provincia: string) => {
    if (!manifiestoId) return;
    setCopiando(provincia);
    try {
      let detalle = detalles[provincia];
      if (!detalle) {
        detalle = await obtenerMiRutaProvincia(manifiestoId, provincia);
        setDetalles((previos) => ({ ...previos, [provincia]: detalle }));
      }
      if (detalle.paradas.length === 0) {
        toast.error(`La ruta de ${provincia} no tiene paradas.`);
        return;
      }
      const copiado = await copiarAlPortapapeles(
        rutaComoTexto(detalle, provincia, datosDelMensaje())
      );
      if (copiado) {
        toast.success(`Ruta de ${provincia} copiada: pégala en WhatsApp`);
      } else {
        toast.error(
          "El navegador no dejó copiar la ruta. Prueba desde el Excel."
        );
      }
    } catch {
      toast.error("No se pudo preparar la ruta para copiar.");
    } finally {
      setCopiando(null);
    }
  };

  // Prepara el texto con todas las provincias asignadas. Se piden las paradas
  // que falten, así el repartidor no tiene que abrir «Ver paradas» antes.
  const prepararRutaCompleta = useCallback(async () => {
    if (!manifiestoId || !miRuta) return null;
    const pares = await Promise.all(
      miRuta.provincias.map(async ({ provincia }) => {
        const guardado = detalles[provincia];
        if (guardado) return { provincia, ruta: guardado };
        return {
          provincia,
          ruta: await obtenerMiRutaProvincia(manifiestoId, provincia),
        };
      })
    );
    setDetalles((previos) => {
      const siguientes = { ...previos };
      for (const par of pares) siguientes[par.provincia] = par.ruta;
      return siguientes;
    });

    const conParadas = pares.filter((par) => par.ruta.paradas.length > 0);
    if (conParadas.length === 0) return null;
    return {
      texto: rutaCompletaComoTexto(conParadas, datosDelMensaje()),
      provincias: conParadas.length,
    };
  }, [manifiestoId, miRuta, detalles, datosDelMensaje]);

  // Compartir: abre la hoja del teléfono con el texto ya puesto, y el
  // repartidor solo elige WhatsApp y pulsa enviar. Si el navegador no tiene
  // hoja de compartir (escritorio), se copia para no dejarlo sin salida: es el
  // único botón para toda la ruta, y el de copiar por provincia sigue aparte.
  const compartirTodo = async () => {
    setCompartiendoTodo(true);
    try {
      const preparado = await prepararRutaCompleta();
      if (!preparado) {
        toast.error("Ninguna de tus provincias tiene paradas.");
        return;
      }
      const resultado = await compartirTexto("Mi ruta", preparado.texto);
      // Si la hoja salió, o el repartidor la cerró, no hay nada más que hacer.
      if (resultado !== "no-disponible") return;

      const copiado = await copiarAlPortapapeles(preparado.texto);
      if (copiado) {
        toast.success(
          "Este navegador no abre la hoja de compartir. " +
            `Ruta de ${preparado.provincias} provincia${
              preparado.provincias === 1 ? "" : "s"
            } copiada: pégala en WhatsApp`
        );
      } else {
        toast.error(
          "El navegador no dejó compartir ni copiar la ruta. Prueba desde el Excel."
        );
      }
    } catch {
      toast.error("No se pudo preparar la ruta para compartir.");
    } finally {
      setCompartiendoTodo(false);
    }
  };

  const termino = normalizarTexto(busqueda);

  // Buscar recorre todas las provincias, no solo la desplegada: pide las que
  // falten y las guarda para no repetir la llamada al escribir otra letra.
  useEffect(() => {
    if (!manifiestoId || !miRuta || !termino) return;
    const faltan = miRuta.provincias
      .map((provincia) => provincia.provincia)
      .filter((nombre) => !detalles[nombre]);
    if (faltan.length === 0) return;

    let cancelado = false;
    setCargandoBusqueda(true);
    Promise.all(
      faltan.map((nombre) =>
        obtenerMiRutaProvincia(manifiestoId, nombre).then(
          (datos) => [nombre, datos] as const
        )
      )
    )
      .then((pares) => {
        if (cancelado) return;
        setDetalles((previos) => {
          const siguientes = { ...previos };
          for (const [nombre, datos] of pares) siguientes[nombre] = datos;
          return siguientes;
        });
      })
      .catch(() => {
        if (!cancelado) {
          toast.error("No se pudieron cargar todas las paradas para buscar.");
        }
      })
      .finally(() => {
        if (!cancelado) setCargandoBusqueda(false);
      });

    return () => {
      cancelado = true;
    };
  }, [manifiestoId, miRuta, termino, detalles]);

  // Paradas de cada provincia que coinciden con la búsqueda.
  const coincidencias = useMemo(() => {
    if (!miRuta || !termino) return [];
    return miRuta.provincias
      .map((provincia) => {
        const paradas = detalles[provincia.provincia]?.paradas ?? [];
        return {
          provincia: provincia.provincia,
          total: provincia.paradas,
          paradas: paradas.filter((parada) =>
            normalizarTexto(
              [parada.remitente, parada.destinatario, ...parada.hbls].join(" ")
            ).includes(termino)
          ),
        };
      })
      .filter((grupo) => grupo.paradas.length > 0);
  }, [miRuta, termino, detalles]);

  const totalCoincidencias = coincidencias.reduce(
    (suma, grupo) => suma + grupo.paradas.length,
    0
  );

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
      <div className="mb-6">
        <PageHeader
          icono={Truck}
          titulo="Mi ruta"
          iconoEnCirculo
          subtitulo={
            <>
              {repartidor ? (
                <>
                  Repartidor: <b className="text-slate-700">{repartidor}</b>
                </>
              ) : (
                "Tus provincias, paradas y bultos"
              )}
              {metadata ? ` · ${metadata.nombre_archivo}` : ""}
            </>
          }
        />
      </div>

      {cargando ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando tu ruta…
        </div>
      ) : error ? (
        <Aviso tono="error">{error}</Aviso>
      ) : !miRuta || miRuta.provincias.length === 0 ? (
        <Aviso>
          Todavía no tienes provincias asignadas en este manifiesto. Si crees
          que es un error, habla con quien reparte el trabajo.
        </Aviso>
      ) : (
        <>
          {/* Totales de todo lo asignado en el manifiesto */}
          <FilaMetricas className="mb-6">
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
              <TarjetaMetrica
                key={dato.etiqueta}
                variante="tarjeta"
                etiqueta={dato.etiqueta}
                valor={dato.valor}
              />
            ))}
          </FilaMetricas>

          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={busqueda}
                onChange={(evento) => setBusqueda(evento.target.value)}
                placeholder="Buscar por HBL, remitente o destinatario"
                aria-label="Buscar por HBL, remitente o destinatario"
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => setBusqueda("")}
                  aria-label="Quitar la búsqueda"
                  className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => actualizar(true)}
              disabled={actualizando}
              aria-label="Actualizar la ruta"
              className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 active:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60 disabled:hover:border-slate-300 disabled:hover:bg-transparent"
            >
              {actualizando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {actualizando ? "Actualizando…" : "Actualizar"}
            </button>
            <button
              type="button"
              onClick={descargarTodo}
              disabled={descargandoTodo}
              className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 active:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60 disabled:hover:border-slate-300 disabled:hover:bg-transparent"
            >
              {descargandoTodo ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Descargar todo el Excel
            </button>
            <button
              type="button"
              onClick={compartirTodo}
              disabled={compartiendoTodo}
              className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              {compartiendoTodo ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
              {compartiendoTodo
                ? "Compartiendo…"
                : "Compartir por WhatsApp"}
            </button>
          </div>

          {termino ? (
            <ResultadosBusqueda
              termino={busqueda.trim()}
              cargando={cargandoBusqueda}
              coincidencias={coincidencias}
              total={totalCoincidencias}
              onLimpiar={() => setBusqueda("")}
              onCambiarEstado={cambiarEstadoHbl}
            />
          ) : (
            <div className="space-y-4">
              {miRuta.provincias.map((provincia) => (
                <ProvinciaCard
                  key={provincia.provincia}
                  provincia={provincia}
                  abierta={abierta === provincia.provincia}
                  detalle={
                    abierta === provincia.provincia
                      ? detalles[provincia.provincia] ?? null
                      : null
                  }
                  cargandoDetalle={cargandoDetalle === provincia.provincia}
                  descargando={descargando === provincia.provincia}
                  copiando={copiando === provincia.provincia}
                  onVerParadas={() => verParadas(provincia.provincia)}
                  onDescargar={() => descargar(provincia.provincia)}
                  onCopiar={() => copiar(provincia.provincia)}
                  onCambiarEstado={cambiarEstadoHbl}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Segundos que se espera la ruta antes de darla por fallida.
const TIEMPO_MAXIMO_CARGA = 20_000;

// Una petición que no responde no puede dejar la pantalla esperando para
// siempre: pasado el tiempo, se rechaza y quien llama decide qué hacer.
function conTiempoLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const reloj = setTimeout(
      () => rechazar(new Error("La petición tardó demasiado.")),
      ms
    );
    promesa.then(
      (valor) => {
        clearTimeout(reloj);
        resolver(valor);
      },
      (error) => {
        clearTimeout(reloj);
        rechazar(error);
      }
    );
  });
}

/** Paradas que coinciden con la búsqueda, agrupadas por provincia. */
function ResultadosBusqueda({
  termino,
  cargando,
  coincidencias,
  total,
  onLimpiar,
  onCambiarEstado,
}: {
  termino: string;
  cargando: boolean;
  coincidencias: { provincia: string; total: number; paradas: ParadaRuta[] }[];
  total: number;
  onLimpiar: () => void;
  onCambiarEstado: (
    provincia: string,
    hbl: string,
    estado: string
  ) => Promise<void>;
}) {
  if (cargando && total === 0) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Buscando en tus
        provincias…
      </div>
    );
  }

  if (total === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Ninguna parada coincide con «{termino}».{" "}
        <button
          type="button"
          onClick={onLimpiar}
          className="font-medium text-primary hover:underline"
        >
          Quitar la búsqueda
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {total} parada{total === 1 ? "" : "s"} con «{termino}»
        {cargando ? " · buscando en el resto de provincias…" : ""}
      </p>
      {coincidencias.map((grupo) => (
        <section
          key={grupo.provincia}
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <MapPin className="h-5 w-5 flex-shrink-0 text-primary" />
            <h2 className="min-w-0 flex-1 text-base font-semibold text-slate-900">
              {grupo.provincia}
            </h2>
            <span className="text-xs text-slate-500">
              {grupo.paradas.length} de {grupo.total} parada
              {grupo.total === 1 ? "" : "s"}
            </span>
          </div>
          <div className="p-4">
            <ListaParadas
              paradas={grupo.paradas}
              onCambiarEstado={(hbl, estado) =>
                onCambiarEstado(grupo.provincia, hbl, estado)
              }
            />
          </div>
        </section>
      ))}
    </div>
  );
}

/** Lista de paradas en el orden de la ruta. */
function ListaParadas({
  paradas,
  onCambiarEstado,
}: {
  paradas: ParadaRuta[];
  onCambiarEstado: (hbl: string, estado: string) => Promise<void>;
}) {
  return (
    <ol className="space-y-2">
      {paradas.map((parada) => (
        <li key={parada.clave} className="rounded-xl border border-slate-200 p-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
              {parada.orden}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">
                  {parada.direccion}
                </span>
                {/* El municipio va resaltado para no confundirlo con los
                    nombres de remitente y destinatario. */}
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                  {parada.municipio}
                </span>
              </div>
              <div className="truncate text-xs text-slate-600">
                Remitente: {parada.remitente || "—"}
              </div>
              <div className="truncate text-xs text-slate-500">
                Destinatario: {parada.destinatario || "—"}
                {parada.telefono ? ` · ${parada.telefono}` : ""}
              </div>
              {/* Un estado por HBL: el repartidor puede cerrar cada uno. */}
              <div className="mt-1.5 flex flex-col gap-1.5">
                {parada.hbls.map((hbl) => (
                  <div key={hbl} className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                      {hbl}
                    </span>
                    <EstadoBadge
                      hbl={hbl}
                      estado={parada.estados_hbl?.[hbl] ?? parada.estado}
                      tamano="xs"
                      editable
                      opciones={ESTADOS_REPARTIDOR}
                      guardar={(nuevo) => onCambiarEstado(hbl, nuevo)}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="flex-shrink-0 text-right">
              <div className="text-sm font-semibold text-slate-900">
                {parada.bultos} bulto{parada.bultos === 1 ? "" : "s"}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function ProvinciaCard({
  provincia,
  abierta,
  detalle,
  cargandoDetalle,
  descargando,
  copiando,
  onVerParadas,
  onDescargar,
  onCopiar,
  onCambiarEstado,
}: {
  provincia: ProvinciaMiRuta;
  abierta: boolean;
  detalle: RutaRepartidor | null;
  cargandoDetalle: boolean;
  descargando: boolean;
  copiando: boolean;
  onVerParadas: () => void;
  onDescargar: () => void;
  onCopiar: () => void;
  onCambiarEstado: (
    provincia: string,
    hbl: string,
    estado: string
  ) => Promise<void>;
}) {
  const metricas = [
    { etiqueta: "Paradas", valor: provincia.paradas },
    { etiqueta: "HBL", valor: provincia.hbls },
    { etiqueta: "Bultos", valor: provincia.bultos },
    { etiqueta: "Peso", valor: kg(provincia.peso) },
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
            onClick={onCopiar}
            disabled={copiando}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
          >
            {copiando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copiando ? "Copiando…" : "Copiar para WhatsApp"}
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
          <TarjetaMetrica
            key={metrica.etiqueta}
            variante="compacta"
            etiqueta={metrica.etiqueta}
            valor={metrica.valor}
          />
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
              <ListaParadas
                paradas={detalle.paradas}
                onCambiarEstado={(hbl, estado) =>
                  onCambiarEstado(provincia.provincia, hbl, estado)
                }
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}
