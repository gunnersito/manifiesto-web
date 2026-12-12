"use client";
import { useEffect, useState } from "react";
import { rolActual } from "@/lib/rol";
import { ordenarManifiestosPorNumero } from "@/lib/manifiestos";
import Link from "next/link";
import AutocompleteUbicacion from "@/components/AutocompleteUbicacion";
import { LoadingModal } from "@/components/ui/loading-modal";
import { PageHeader } from "@/components/ui/page-header";
import { Aviso } from "@/components/ui/aviso";
import {
  Download,
  Upload,
  FileSpreadsheet,
  Truck,
  MapPin,
  Loader2,
  AlertCircle,
  ChevronDown,
  Info,
} from "lucide-react";
import { useManifiesto } from "@/contexts/ManifiestoContext";
import {
  descargarMiManifiestoExcel,
  descargarMiRutaCompletaExcel,
  exportarProvinciaPorId,
  exportarHojaRutaPorId,
  exportarPorMunicipiosPorId,
  exportarTodasProvinciasPorId,
} from "@/lib/api";

export default function ExportarPage() {
  const [menuAbierto, setMenuAbierto] = useState(false);
  // El admin exporta todo. El invitado baja el Excel completo. El reparto solo
  // baja lo suyo. El rol se lee en el navegador, así que empieza en null
  // (desconocido) y la pantalla espera a saberlo antes de pintar los bloques:
  // si no, el reparto ve un instante los del admin.
  const [rol, setRol] = useState<string | null>(null);
  const esAdmin = rol === "admin";
  const esRepartidor = rol === "repartidor";
  const { metadata, manifiestoId, manifiestos, seleccionarManifiesto } = useManifiesto();

  const manifiestosOrdenados = ordenarManifiestosPorNumero(manifiestos);

  useEffect(() => {
    setRol(rolActual());
  }, []);

  const [provinciaSel, setProvinciaSel] = useState<string>("");
  const [exportando, setExportando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const provincias = metadata?.resumen.map((p) => p.provincia) || [];

  const handleExportar = async (tipo: string, fn: () => Promise<void>) => {
    setExportando(tipo);
    setError(null);
    try {
      await fn();
    } catch (err: any) {
      // El reparto solo baja lo suyo: un 404 significa que no tiene nada asignado.
      const estado = err?.response?.status;
      setError(
        esRepartidor && estado === 404
          ? tipo === "manifiesto-mio"
            ? "No tienes municipios asignados en este manifiesto."
            : "No tienes provincias asignadas en este manifiesto."
          : err.message || "Error al exportar. Puede que el servidor esté tardando mucho, intenta de nuevo."
      );
    } finally {
      setExportando(null);
    }
  };

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 py-12 px-4">
      <div className="w-full space-y-6">
        {/* Header con Selector */}
        <div className="flex items-end justify-between flex-wrap gap-4">
          <PageHeader
            icono={Download}
            titulo="Exportar"
            subtitulo="Selecciona un manifiesto para exportar sus datos"
            tamano="lg"
          />

          {/* Selector de manifiesto */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuAbierto(!menuAbierto)}
              className="w-full flex items-center justify-between h-10 px-3 border border-slate-300 rounded-lg bg-white hover:border-slate-400 transition-colors text-sm"
            >
              <span className="truncate font-medium text-slate-900">
                {metadata ? `${metadata.nombre_archivo} (${metadata.total_filas} HBLs)` : "Selecciona un manifiesto..."}
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform ${menuAbierto ? "rotate-180" : ""}`} />
            </button>

            {menuAbierto && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuAbierto(false)} />
                <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg" style={{ maxHeight: "200px", overflowY: "auto" }}>
                  {manifiestosOrdenados.map((m) => {
                    const esActivo = m.id === manifiestoId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={async () => {
                          await seleccionarManifiesto(m.id);
                          setMenuAbierto(false);
                        }}
                        className={`w-full text-left px-3 py-2 text-sm hover:bg-slate-50 transition-colors truncate ${esActivo ? "bg-primary/5 text-primary font-medium" : "text-slate-700"}`}
                      >
                        {m.nombre_archivo} ({m.total_filas} HBLs)
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Sesión antigua sin rol: no se enseña ni el bloque del admin ni el
            del reparto, porque no se sabe cuál toca. */}
        {rol === "" && (
          <Aviso tono="error">
            Esta sesión no dice qué rol tienes. Cierra la sesión en el menú y
            vuelve a entrar para ver lo que puedes descargar.
          </Aviso>
        )}

        {!metadata && rol !== "" && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-12 text-center">
            <Download className="mx-auto mb-4 h-14 w-14 text-slate-300" />
            <h2 className="text-xl font-bold text-slate-900 mb-2">
              {esAdmin ? "No hay manifiesto cargado" : "No hay manifiesto elegido"}
            </h2>
            <p className="text-slate-600 mb-6">
              {esAdmin
                ? "Sube un manifiesto Excel para exportar sus datos."
                : "Elige un manifiesto en el menú de arriba, donde pone el nombre del archivo, para ver tus descargas."}
            </p>
            {/* Solo el admin sube manifiestos: ni el reparto ni el invitado
                tienen esa pantalla, así que no se les ofrece. */}
            {esAdmin && (
              <Link
                href="/"
                className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-white font-medium px-6 py-3 rounded-lg transition-colors"
              >
                <Upload className="w-5 h-5" />
                Ir a Subir
              </Link>
            )}
          </div>
        )}

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-red-700">{error}</div>
          </div>
        )}

        {metadata && rol !== null && rol !== "" && (
          <>
            {/* Bloque 1: el reparto baja sus entregas y su manifiesto; el
                resto, todas las provincias en un Excel. */}
            {manifiestoId && esRepartidor && (
              <>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                      <Truck className="w-6 h-6 text-primary" />
                    </div>
                    <div className="flex-1">
                      <h2 className="text-lg font-semibold text-slate-900 mb-1">
                        Mis entregas (HBL)
                      </h2>
                      <p className="text-sm text-slate-600 mb-4">
                        Todos los HBL de las provincias y municipios que tienes asignados, en un solo Excel con una hoja por provincia y un resumen delante.
                      </p>
                      <button
                        onClick={() => handleExportar("entregas", () => descargarMiRutaCompletaExcel(manifiestoId!))}
                        disabled={exportando !== null}
                        className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 disabled:bg-slate-300 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors"
                      >
                        {exportando === "entregas" ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Generando... (esto puede tardar)
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            Descargar Excel de mis provincias
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                      <FileSpreadsheet className="w-6 h-6 text-primary" />
                    </div>
                    <div className="flex-1">
                      <h2 className="text-lg font-semibold text-slate-900 mb-1">
                        Manifiesto
                      </h2>
                      <p className="text-sm text-slate-600 mb-4">
                        Excel completo de tus provincias o municipios asignados, con una hoja por provincia y el resumen general.
                      </p>
                      <button
                        onClick={() => handleExportar("manifiesto-mio", () => descargarMiManifiestoExcel(manifiestoId!))}
                        disabled={exportando !== null}
                        className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 disabled:bg-slate-300 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors"
                      >
                        {exportando === "manifiesto-mio" ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Generando... (esto puede tardar)
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            Descargar manifiesto completo
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {manifiestoId && !esRepartidor && (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center flex-shrink-0">
                    <FileSpreadsheet className="w-6 h-6 text-primary" />
                  </div>
                  <div className="flex-1">
                    <h2 className="text-lg font-semibold text-slate-900 mb-1">
                      Exportar todas las provincias
                    </h2>
                    <p className="text-sm text-slate-600 mb-4">
                      {`Genera un Excel con una hoja por provincia (${metadata.total_provincias} en total), más una hoja de resumen general.`}
                    </p>
                    <button
                      onClick={() => handleExportar("todas", () => exportarTodasProvinciasPorId(manifiestoId!, metadata?.nombre_archivo || `manifiesto_${manifiestoId}`))}
                      disabled={exportando !== null}
                      className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 disabled:bg-slate-300 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors"
                    >
                      {exportando === "todas" ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Generando... (esto puede tardar)
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          Descargar Excel completo
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Bloque 2: Por provincia. El reparto no baja una provincia suelta. */}
            {!esRepartidor && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
              <div className="flex items-start gap-4 mb-6">
                <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center flex-shrink-0">
                  <MapPin className="w-6 h-6 text-green-600" />
                </div>
                <div className="flex-1">
                  <h2 className="text-lg font-semibold text-slate-900 mb-1">
                    Exportar por provincia
                  </h2>
                  <p className="text-sm text-slate-600">
                    {esAdmin
                      ? "Selecciona una provincia y descarga su manifiesto, hoja de ruta o por municipios."
                      : "Selecciona una provincia y descarga su manifiesto completo."}
                  </p>
                </div>
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  Provincia
                </label>
                <AutocompleteUbicacion
                  values={provinciaSel ? [provinciaSel] : []}
                  onChange={(vals) => setProvinciaSel(vals[0] || "")}
                  opciones={provincias}
                  provincias={provincias}
                  placeholder="— Selecciona una provincia —"
                />
              </div>

              {provinciaSel && (
                <div className={`grid grid-cols-1 gap-3 mt-6 pt-6 border-t border-slate-200 ${esAdmin ? "md:grid-cols-3" : ""}`}>
                  <button
                    onClick={() => handleExportar("manifiesto", () => exportarProvinciaPorId(manifiestoId!, provinciaSel, metadata?.nombre_archivo || ""))}
                    disabled={exportando !== null}
                    className="flex items-center gap-3 p-4 border border-slate-200 rounded-lg hover:border-primary/40 hover:bg-primary/5 transition-colors text-left disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-5 h-5 text-primary flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-900 text-sm">Manifiesto</div>
                      <div className="text-xs text-slate-500">Excel completo</div>
                    </div>
                    {exportando === "manifiesto" && <Loader2 className="w-4 h-4 animate-spin text-primary" />}
                  </button>

                  {esAdmin && (
                  <button
                    onClick={() => handleExportar("ruta", () => exportarHojaRutaPorId(manifiestoId!, provinciaSel, metadata?.nombre_archivo || ""))}
                    disabled={exportando !== null}
                    className="flex items-center gap-3 p-4 border border-slate-200 rounded-lg hover:border-green-400 hover:bg-green-50/30 transition-colors text-left disabled:opacity-50"
                  >
                    <Truck className="w-5 h-5 text-green-600 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-900 text-sm">Hoja de ruta</div>
                      <div className="text-xs text-slate-500">Para el repartidor</div>
                    </div>
                    {exportando === "ruta" && <Loader2 className="w-4 h-4 animate-spin text-green-600" />}
                  </button>
                  )}

                  {esAdmin && (
                  <button
                    onClick={() => handleExportar("municipios", () => exportarPorMunicipiosPorId(manifiestoId!, provinciaSel, metadata?.nombre_archivo || ""))}
                    disabled={exportando !== null}
                    className="flex items-center gap-3 p-4 border border-slate-200 rounded-lg hover:border-purple-400 hover:bg-purple-50/30 transition-colors text-left disabled:opacity-50"
                  >
                    <MapPin className="w-5 h-5 text-purple-600 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-900 text-sm">Por municipios</div>
                      <div className="text-xs text-slate-500">Una hoja por municipio</div>
                    </div>
                    {exportando === "municipios" && <Loader2 className="w-4 h-4 animate-spin text-purple-600" />}
                  </button>
                  )}
                </div>
              )}
            </div>
            )}

            {/* Tip */}
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 text-sm text-slate-700 flex items-start gap-2">
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-primary" />
              <span><b>Tip:</b> Los Excel exportados incluyen los estados actuales (Pendiente, Despachada, Devuelto Almacén, Entregada) que hayas marcado.</span>
            </div>
          </>
        )}
      </div>
      <LoadingModal
        isOpen={exportando !== null}
        text={`Generando el archivo Excel... Esto puede tardar unos segundos.`}
      />
    </main>
  );
}
