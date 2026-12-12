import axios from "axios";
import Cookies from "js-cookie";

// Las peticiones van a /api del propio origen: next.config.ts reenvía esa ruta
// a la API (variable API_URL). Al ser same-origin no hace falta CORS y la
// cookie de sesión funciona con SameSite=Lax.
export const API_URL = "/api";

export const api = axios.create({
  baseURL: API_URL,
  // La sesión viaja en una cookie httpOnly emitida por el backend: el navegador
  // la adjunta sola y el token nunca pasa por JavaScript.
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// La cookie `sesion` no lleva el token (ese es httpOnly): solo le dice al
// middleware que hay una sesión abierta. Las demás son datos de interfaz.
export function limpiarSesion() {
  Cookies.remove("sesion");
  // Cookie antigua de cuando el token vivía en JavaScript.
  Cookies.remove("token");
  Cookies.remove("role");
  Cookies.remove("username");
  if (typeof window !== "undefined") {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("username");
    localStorage.removeItem("manifiesto_id");
  }
}

// Si el token caduca o deja de ser válido, la API responde 401. En vez de dejar
// las páginas con errores sueltos, se limpia la sesión y se vuelve al login.
// El propio /auth/login responde 401 con la contraseña incorrecta, así que se
// excluye para que el formulario pueda mostrar su mensaje.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const esLogin = String(error.config?.url || "").includes("/auth/login");
    if (
      error.response?.status === 401 &&
      !esLogin &&
      typeof window !== "undefined"
    ) {
      limpiarSesion();
      // El aviso dice por qué se vuelve al login: sin él, la pantalla solo
      // parpadea y no se sabe si la sesión no se guardó o si caducó. El motivo
      // lo pone la API (falta la cookie, token roto...).
      try {
        const motivo = error.response?.data?.detail;
        if (motivo) sessionStorage.setItem("motivoSesion", String(motivo));
      } catch {
        // Sin sessionStorage se pierde el detalle, no la vuelta al login.
      }
      window.location.href = "/login?sesion=expirada";
    }
    return Promise.reject(error);
  }
);

export async function loginRequest(username: string, password: string) {
  // Cookie antigua de cuando el token vivía en JavaScript: se borra ANTES de
  // pedir el token. Si se borra después, en Safari se lleva por delante la
  // cookie httpOnly recién puesta (Safari deja escribir cookies httpOnly desde
  // JavaScript) y el login entra sin sesión detrás.
  Cookies.remove("token");

  const response = await api.post("/auth/login", { username, password });
  // El token lo guarda el backend en su cookie httpOnly; aquí solo se marca la
  // sesión (para el middleware) y los datos que muestran las pantallas.
  Cookies.set("sesion", "1", { expires: 7, sameSite: "lax" });
  Cookies.set("role", response.data.role, { expires: 7 });
  Cookies.set("username", response.data.username, { expires: 7 });
  return response.data;
}

export async function logoutRequest() {
  try {
    // La cookie httpOnly solo la puede borrar el backend.
    await api.post("/auth/logout");
  } catch {
    // Aunque la API falle, la sesión local se cierra igual.
  }
  limpiarSesion();
  window.location.href = "/login";
}
