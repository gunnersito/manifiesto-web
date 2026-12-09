"use client";
import { useEffect, useId, useRef } from "react";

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
//
// Lo que daba <dialog> y se conserva aquí: el foco entra en el panel al abrir,
// Tab da vueltas dentro y el foco vuelve al botón que abrió el diálogo.
const ENFOCABLES = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
].join(",");

export function Modal({ isOpen, onClose, title, description, icon, children }: ModalProps) {
    const tituloId = useId();
    const panelRef = useRef<HTMLDivElement>(null);
    const focoAnterior = useRef<HTMLElement | null>(null);

    // Guarda quién abrió el diálogo, enfoca el panel y devuelve el foco al cerrar.
    useEffect(() => {
        if (!isOpen) return;

        const disparador =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        focoAnterior.current = disparador === document.body ? null : disparador;
        panelRef.current?.focus();

        return () => {
            const anterior = focoAnterior.current;
            focoAnterior.current = null;
            if (anterior && document.contains(anterior)) anterior.focus();
        };
    }, [isOpen]);

    // Escape cierra el diálogo, Tab no sale del panel y el fondo no se desplaza.
    useEffect(() => {
        if (!isOpen) return;

        const delPanel = () => {
            const panel = panelRef.current;
            if (!panel) return [] as HTMLElement[];
            return Array.from(panel.querySelectorAll<HTMLElement>(ENFOCABLES)).filter(
                (el) => el.offsetParent !== null
            );
        };

        // La lista de un desplegable se monta en <body> y sigue en el DOM al
        // cerrarse; solo cuenta la que está abierta.
        const hayListaAbierta = () =>
            Array.from(
                document.querySelectorAll<HTMLElement>('[data-slot="select-content"]')
            ).some((el) => el.hasAttribute("data-open") && el.offsetParent !== null);

        const alPulsar = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                onClose();
                return;
            }
            if (e.key !== "Tab") return;

            // Con una lista abierta, Base UI se encarga de Tab: cerrar la lista
            // y volver al disparador del panel.
            if (hayListaAbierta()) return;

            const panel = panelRef.current;
            const lista = delPanel();
            if (!panel) return;
            if (lista.length === 0) {
                e.preventDefault();
                panel.focus();
                return;
            }

            const primero = lista[0];
            const ultimo = lista[lista.length - 1];
            const activo = document.activeElement as HTMLElement | null;
            const dentro =
                !!activo && activo !== panel && panel.contains(activo);

            if (e.shiftKey) {
                if (!dentro || activo === primero) {
                    e.preventDefault();
                    ultimo.focus();
                }
            } else if (!dentro || activo === ultimo) {
                e.preventDefault();
                primero.focus();
            }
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
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={tituloId}
                tabIndex={-1}
                className="relative flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/5 outline-none"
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
