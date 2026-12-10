"use client";

import { KeyRound, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";

export type NuevoAcceso = {
  repartidor: string;
  username: string;
  password: string;
};

/** Ventana para crear la cuenta con la que entra un repartidor. */
export function DialogoAcceso({
  acceso,
  creando,
  onUsuario,
  onPassword,
  onCrear,
  onCerrar,
}: {
  acceso: NuevoAcceso | null;
  creando: boolean;
  onUsuario: (valor: string) => void;
  onPassword: (valor: string) => void;
  onCrear: (evento: React.FormEvent) => void;
  onCerrar: () => void;
}) {
  return (
    <Modal isOpen={acceso !== null} onClose={onCerrar} title="Crear acceso">
      <form onSubmit={onCrear} className="space-y-4">
        <p className="text-sm text-slate-600">
          Cuenta para <b>{acceso?.repartidor}</b>. Entrará con su usuario y verá
          solo sus provincias y municipios.
        </p>
        <div>
          <label
            htmlFor="acceso-usuario"
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            Usuario
          </label>
          <input
            id="acceso-usuario"
            required
            value={acceso?.username ?? ""}
            onChange={(evento) => onUsuario(evento.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label
            htmlFor="acceso-password"
            className="mb-1 block text-sm font-medium text-slate-700"
          >
            Contraseña
          </label>
          <input
            id="acceso-password"
            required
            minLength={8}
            type="password"
            value={acceso?.password ?? ""}
            onChange={(evento) => onPassword(evento.target.value)}
            placeholder="Al menos 8 caracteres"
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
            disabled={creando}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {creando ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <KeyRound className="h-4 w-4" />
            )}
            Crear acceso
          </button>
        </div>
      </form>
    </Modal>
  );
}
