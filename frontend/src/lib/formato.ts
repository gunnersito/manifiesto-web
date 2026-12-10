// Formato único de los números que se ven en la web, para que el mismo dato
// salga igual en todas las pantallas.

/** Importe en dólares con dos decimales fijos: 0 → "$0.00", 7.5 → "$7.50". */
export function usd(valor: number | null | undefined): string {
  return `$${(valor ?? 0).toFixed(2)}`;
}

/** Peso en kilos con un decimal: 573.34 → "573.3 kg". */
export function kg(valor: number | null | undefined): string {
  return `${(valor ?? 0).toFixed(1)} kg`;
}

/** Número con los decimales que se pidan: 2151.7 → "2151.70". */
export function numero(valor: number | null | undefined, decimales = 0): string {
  return (valor ?? 0).toFixed(decimales);
}
