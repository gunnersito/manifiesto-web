/**
 * Tarjeta de una cifra con su etiqueta, y la fila que las agrupa.
 *
 * Tres variantes, una por cada forma que ya se usaba en la web:
 * - "plana": fondo gris y el número delante de la etiqueta (Provincias).
 * - "tarjeta": recuadro con borde (totales de Mi ruta).
 * - "compacta": una celda dentro de una tarjeta (métricas de una provincia).
 */
const VARIANTES = {
  plana: {
    caja: "flex items-baseline gap-2 rounded-lg bg-slate-50 px-3 py-2",
    etiqueta: "text-xs text-slate-600",
    valor: "text-xl font-bold leading-none text-slate-900",
    valorPrimero: true,
  },
  tarjeta: {
    caja: "rounded-xl border border-slate-200 bg-white p-4 shadow-sm",
    etiqueta: "text-xs font-medium uppercase tracking-wide text-slate-500",
    valor: "mt-1 text-xl font-bold text-slate-900",
    valorPrimero: false,
  },
  compacta: {
    caja: "px-4 py-3",
    etiqueta: "text-[10px] font-semibold uppercase tracking-wider text-slate-500",
    valor: "text-sm font-bold text-slate-900",
    valorPrimero: false,
  },
} as const;

export function TarjetaMetrica({
  etiqueta,
  valor,
  variante = "tarjeta",
  className = "",
}: {
  etiqueta: string;
  valor: React.ReactNode;
  variante?: keyof typeof VARIANTES;
  className?: string;
}) {
  const estilo = VARIANTES[variante];

  return (
    <div className={`${estilo.caja} ${className}`}>
      {estilo.valorPrimero ? (
        <>
          <span className={estilo.valor}>{valor}</span>
          <span className={estilo.etiqueta}>{etiqueta}</span>
        </>
      ) : (
        <>
          <div className={estilo.etiqueta}>{etiqueta}</div>
          <div className={estilo.valor}>{valor}</div>
        </>
      )}
    </div>
  );
}

/** Fila de tarjetas que se reparte en columnas según el ancho de la pantalla. */
export function FilaMetricas({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 ${className}`}
    >
      {children}
    </div>
  );
}
