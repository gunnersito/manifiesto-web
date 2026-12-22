"use client";

import {
  KeyRound,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Truck,
} from "lucide-react";
import { usd } from "@/lib/formato";
import type { ResumenRutas } from "@/lib/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

/**
 * Columna izquierda de Rutas: el equipo de reparto y el reparto de los
 * municipios de la provincia.
 */
export function PanelEquipo({
  resumen,
  repartidores,
  repartidorSel,
  accesos,
  isAdmin,
  nuevoRepartidor,
  asignandoTodos,
  onNuevoRepartidor,
  onAgregar,
  onElegir,
  onBorrar,
  onEditar,
  onAbrirAcceso,
  onCambiarAsignacion,
  onElegirParaTodos,
}: {
  resumen: ResumenRutas;
  repartidores: string[];
  repartidorSel: string;
  accesos: Record<string, string>;
  isAdmin: boolean;
  nuevoRepartidor: string;
  asignandoTodos: boolean;
  onNuevoRepartidor: (valor: string) => void;
  onAgregar: (evento: React.FormEvent) => void;
  onElegir: (nombre: string) => void;
  onBorrar: (nombre: string) => void;
  onEditar: (nombre: string) => void;
  onAbrirAcceso: (nombre: string) => void;
  onCambiarAsignacion: (municipio: string, valor: string) => void;
  onElegirParaTodos: (nombre: string) => void;
}) {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200/80 bg-white p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <Truck className="h-5 w-5 text-primary" /> Repartidores
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Se dan de alta una vez y sirven para todos los manifiestos.
        </p>

        {isAdmin && (
          <form onSubmit={onAgregar} className="mt-4 flex gap-2">
            <input
              value={nuevoRepartidor}
              onChange={(evento) => onNuevoRepartidor(evento.target.value)}
              placeholder="Nombre del repartidor"
              aria-label="Nombre del repartidor"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              className="flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90"
            >
              <Plus className="h-4 w-4" /> Añadir
            </button>
          </form>
        )}

        {repartidores.length === 0 ? (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            Todavía no hay repartidores.{" "}
            {isAdmin ? "Añade el primero arriba." : "Pide a un administrador que los cree."}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {repartidores.map((nombre) => {
              const datos = resumen.repartidores.find((r) => r.nombre === nombre);
              const activo = repartidorSel === nombre;
              return (
                <li key={nombre}>
                  <div
                    className={`flex items-center gap-2 rounded-lg border p-2 ${
                      activo ? "border-primary/40 bg-primary/5" : "border-slate-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onElegir(nombre)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-sm font-medium text-slate-900">
                        {nombre}
                      </div>
                      <div className="text-xs text-slate-600">
                        {datos?.municipios.length ?? 0} municipio(s) ·{" "}
                        {datos?.paradas ?? 0} parada(s) ·{" "}
                        <span className="font-medium text-emerald-700">
                          {usd(datos?.importe_entregadas)} USD a pagar
                        </span>{" "}
                        ({datos?.paradas_entregadas ?? 0} entregada(s))
                        {accesos[nombre] ? ` · acceso: ${accesos[nombre]}` : ""}
                      </div>
                    </button>
                    {isAdmin && !accesos[nombre] && (
                      <button
                        type="button"
                        onClick={() => onAbrirAcceso(nombre)}
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-primary/5 hover:text-primary"
                        aria-label={`Crear acceso para ${nombre}`}
                        title="Crear acceso"
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onEditar(nombre)}
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-primary/5 hover:text-primary"
                        aria-label={`Editar ${nombre}`}
                        title="Editar repartidor"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onBorrar(nombre)}
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                        aria-label={`Eliminar ${nombre}`}
                        title="Eliminar repartidor"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-6 pb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <MapPin className="h-5 w-5 text-primary" /> Municipios
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-600">
              {resumen.total_paradas} paradas · {resumen.total_bultos} bultos ·{" "}
              {usd(resumen.total_importe)} USD ({" "}
              <span className="font-medium text-emerald-700">
                {usd(resumen.importe_entregadas)} USD a pagar
              </span>{" "}
              con {resumen.paradas_entregadas} entregada(s))
            </span>
            {isAdmin && repartidores.length > 0 && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span id="asignar-todos">Asignar todos a</span>
                <Select
                  value="__elegir__"
                  onValueChange={(valor) => {
                    if (valor) onElegirParaTodos(valor);
                  }}
                  disabled={asignandoTodos}
                >
                  <SelectTrigger
                    aria-labelledby="asignar-todos"
                    className="h-9 min-w-40 bg-white px-3 text-sm"
                  >
                    {/* No es un valor elegido: la acción se repite cada vez, así
                        que siempre muestra el mismo texto. */}
                    <span className="flex-1 text-left">Elegir…</span>
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {repartidores.map((nombre) => (
                      <SelectItem key={nombre} value={nombre} className="py-2">
                        {nombre}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </div>
        <div className="max-h-[26rem] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-6 py-2 text-left font-medium">Municipio</th>
                <th className="px-2 py-2 text-right font-medium">Paradas</th>
                <th className="px-6 py-2 text-left font-medium">Repartidor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resumen.municipios.map((municipio) => (
                <tr key={municipio.municipio}>
                  <td className="px-6 py-2">
                    <div className="font-medium text-slate-900">
                      {municipio.municipio}
                    </div>
                    <div className="text-xs text-slate-600">
                      {municipio.ubicadas}/{municipio.paradas} con coordenadas
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right text-slate-600">
                    {municipio.paradas}
                  </td>
                  <td className="px-6 py-2">
                    {isAdmin ? (
                      <Select
                        value={municipio.repartidor ?? "__sin_asignar__"}
                        onValueChange={(valor) =>
                          onCambiarAsignacion(
                            municipio.municipio,
                            !valor || valor === "__sin_asignar__" ? "" : valor
                          )
                        }
                      >
                        <SelectTrigger
                          aria-label={`Repartidor de ${municipio.municipio}`}
                          className="h-9 w-full bg-white px-3 text-xs"
                        >
                          <span className="flex-1 text-left">
                            {municipio.repartidor ?? "Sin asignar"}
                          </span>
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectItem value="__sin_asignar__" className="py-2">
                            Sin asignar
                          </SelectItem>
                          {repartidores.map((nombre) => (
                            <SelectItem key={nombre} value={nombre} className="py-2">
                              {nombre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-xs text-slate-600">
                        {municipio.repartidor ?? "Sin asignar"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
