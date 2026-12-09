"use client";
import { useEffect, useId } from "react";

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    /** Línea corta bajo el título, para explicar qué hace el diálogo. */
    description?: string;
    /** Icono que acompaña al título. */
    icon?: React.ReactNode;
    children: React.ReactNode;
}

// Capa fija propia en vez de <dialog>: dentro de un <dialog> abierto con
// showModal(), las listas de los desplegables se montaban detrás del modal o
// daban un salto al abrirse. Aquí el desplegable va sobre el fondo oscuro y se
// coloca a la primera.
export function Modal({ isOpen, onClose, title, description, icon, children }: ModalProps) {
    const tituloId = useId();

    // Escape cierra el diálogo y el fondo no se desplaza mientras está abierto.
    useEffect(() => {
        if (!isOpen) return;

        const alPulsar = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", alPulsar);

        const overflowAnterior = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.removeEventListener("keydown", alPulsar);
            document.body.style.overflow = overflowAnterior;
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            {/* Fondo: solo cierra si el clic empieza y termina aquí fuera. */}
            <div
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]"
                onClick={onClose}
                aria-hidden="true"
            />

            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={tituloId}
                className="relative flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5"
            >
                <div className="flex items-start gap-3 border-b border-slate-200 px-6 py-4">
                    {icon && (
                        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                            {icon}
                        </span>
                    )}
                    <div className="min-w-0 flex-1">
                        <h3 id={tituloId} className="text-lg font-semibold text-slate-900">
                            {title}
                        </h3>
                        {description && (
                            <p className="mt-0.5 text-sm text-slate-500">{description}</p>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar"
                        className="-mr-2 shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                    </button>
                </div>

                <div className="overflow-y-auto px-6 py-5">{children}</div>
            </div>
        </div>
    );
}
