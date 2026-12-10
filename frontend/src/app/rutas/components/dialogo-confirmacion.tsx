"use client";

import type { ReactNode } from "react";
import { Modal } from "@/components/ui/modal";

export type Confirmacion = {
  titulo: string;
  mensaje: ReactNode;
  accion: string;
  peligro?: boolean;
  alConfirmar: () => void;
  alCancelar?: () => void;
};

/** Confirmación de una acción, con el mismo modal del resto de la app. */
export function DialogoConfirmacion({
  confirmacion,
  onCerrar,
}: {
  confirmacion: Confirmacion | null;
  onCerrar: () => void;
}) {
  return (
    <Modal
      isOpen={confirmacion !== null}
      onClose={onCerrar}
      title={confirmacion?.titulo ?? "Confirmar"}
    >
      <p className="mb-6 text-slate-600">{confirmacion?.mensaje}</p>
      <div className="flex justify-end gap-3">
        <button
          onClick={() => {
            const cancelar = confirmacion?.alCancelar;
            onCerrar();
            cancelar?.();
          }}
          className="rounded-lg px-4 py-2 font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          Cancelar
        </button>
        <button
          onClick={() => {
            const accion = confirmacion?.alConfirmar;
            onCerrar();
            accion?.();
          }}
          className={`rounded-lg px-4 py-2 font-medium text-white transition-colors ${
            confirmacion?.peligro
              ? "bg-red-600 hover:bg-red-700"
              : "bg-primary hover:bg-primary/90"
          }`}
        >
          {confirmacion?.accion}
        </button>
      </div>
    </Modal>
  );
}
