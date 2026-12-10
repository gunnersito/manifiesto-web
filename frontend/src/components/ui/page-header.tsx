import type { LucideIcon } from "lucide-react";

/**
 * Cabecera de una pantalla: icono, título y una línea de subtítulo, con sitio
 * a la derecha para los botones de la página.
 *
 * Se usa en todas las pantallas para que el título quede a la misma altura y
 * con el mismo tamaño. `tamano="lg"` es el de las pantallas de trabajo
 * (Exportar, Manifiestos) y `"md"` el de las pantallas densas (Registros).
 */
export function PageHeader({
  icono: Icono,
  titulo,
  subtitulo,
  acciones,
  tamano = "md",
  iconoEnCirculo = false,
}: {
  icono: LucideIcon;
  titulo: React.ReactNode;
  subtitulo?: React.ReactNode;
  /** Botones o controles de la derecha. */
  acciones?: React.ReactNode;
  tamano?: "lg" | "md";
  /** Icono dentro de un círculo, como en Mi ruta. */
  iconoEnCirculo?: boolean;
}) {
  const claseIcono = tamano === "lg" ? "h-7 w-7" : "h-6 w-6";

  return (
    <div className="flex flex-1 flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        {iconoEnCirculo ? (
          <div className="rounded-full bg-primary/10 p-3">
            <Icono className={`${claseIcono} flex-shrink-0 text-primary`} />
          </div>
        ) : (
          <Icono className={`${claseIcono} flex-shrink-0 text-primary`} />
        )}
        <div className="min-w-0">
          <h1
            className={`font-bold text-slate-900 ${
              tamano === "lg" ? "text-3xl" : "text-2xl"
            }`}
          >
            {titulo}
          </h1>
          {subtitulo ? (
            <p className="mt-1 truncate text-sm text-slate-600">{subtitulo}</p>
          ) : null}
        </div>
      </div>
      {acciones ? (
        <div className="flex flex-wrap items-center gap-2">{acciones}</div>
      ) : null}
    </div>
  );
}
