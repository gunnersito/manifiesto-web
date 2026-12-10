import { AlertCircle, Info } from "lucide-react";

/**
 * Mensaje de una tarjeta vacía o de un error, con el mismo aspecto en todas
 * las pantallas.
 */
export function Aviso({
  children,
  tono = "info",
}: {
  children: React.ReactNode;
  /** "error" para un fallo; "info" para una pantalla sin datos. */
  tono?: "info" | "error";
}) {
  const Icono = tono === "error" ? AlertCircle : Info;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
      <Icono
        className={`mx-auto mb-3 h-8 w-8 ${
          tono === "error" ? "text-red-500" : "text-slate-400"
        }`}
      />
      <p className={tono === "error" ? "text-red-700" : "text-slate-600"}>
        {children}
      </p>
    </div>
  );
}
