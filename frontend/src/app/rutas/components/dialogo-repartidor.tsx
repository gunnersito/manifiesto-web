"use client";

import { Loader2, Pencil } from "lucide-react";
import { Modal } from "@/components/ui/modal";

export type RepartidorEditado = {
  original: string;
  nombre: string;
};

/** Ventana para cambiar el nombre de un repartidor. */
export function DialogoRepartidor({
  editado,
  guardando,
  onNombre,
  onGuardar,
  onCerrar,
}: {
  editado: RepartidorEditado | null;
  guardando: boolean;
  onNombre: (valor: string) => void;
  onGuardar: (evento: React.FormEvent) => void;
  onCerrar: () => void;
}) {
  const sinCambios =
    (editado?.nombre.trim() ?? "") === (editado?.original ?? "");

  return (
    <Modal
      isOpen={editado !== null}
      onClose={onCerrar}
      title="Editar repartidor"
      description="Cambia el nombre. Sus municipios, su base de salida y su cuenta se conservan."
      icon={<Pencil className="h-4 w-4" />}
    >
      <form onSubmit={onGuardar} className="space-y-4">
        <div>
          <label
            htmlFor="repartidor-nombre"
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            Nombre
          </label>
          <input
            id="repartidor-nombre"
            required
            autoFocus
            value={editado?.nombre ?? ""}
            onChange={(evento) => onNombre(evento.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando || sinCambios}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {guardando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Pencil className="h-4 w-4" />
            )}
            Guardar cambios
          </button>
        </div>
      </form>
    </Modal>
  );
}
