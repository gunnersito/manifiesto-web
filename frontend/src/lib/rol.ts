import Cookies from "js-cookie";

/**
 * Rol de la sesión abierta: "admin", "guest" o "repartidor".
 *
 * El login lo guarda en la cookie `role` y en localStorage; aquí se lee de los
 * dos, así que una pantalla no depende de cuál de los dos siga ahí.
 * Devuelve "" cuando no hay sesión o no se está en el navegador.
 */
export function rolActual(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem("role") || Cookies.get("role") || "";
}
