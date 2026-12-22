"use client";
import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { loginRequest } from "@/lib/api";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  // La API manda aquí cuando la cookie de sesión no llegó o caducó. El aviso
  // explica por qué se vuelve al login en vez de dejar la pantalla muda.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const motivo = new URLSearchParams(window.location.search).get("sesion");
    if (!motivo) return;
    // El motivo lo deja el cliente de la API: dice si faltó la cookie o si el
    // token llegó roto, que es lo que hace falta para arreglarlo.
    let detalle = "";
    try {
      detalle = sessionStorage.getItem("motivoSesion") || "";
      sessionStorage.removeItem("motivoSesion");
    } catch {
      detalle = "";
    }
    setError(
      motivo === "expirada"
        ? `La sesión no se guardó o caducó. ${detalle || "Entra de nuevo."}`.trim()
        : "Vuelve a entrar para continuar."
    );
    window.history.replaceState({}, "", "/login");
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // El teclado del móvil añade espacios al final y a veces una mayúscula
    // inicial: el usuario se manda sin espacios para que la cuenta coincida.
    const usuario = username.trim();
    if (!usuario) {
      setError("Escribe tu usuario");
      return;
    }

    setCargando(true);
    try {
      const data = await loginRequest(usuario, password);

      // El token queda en la cookie httpOnly del backend; aquí solo se guardan
      // datos de interfaz. Se borra el token de sesiones anteriores, cuando
      // vivía en localStorage.
      localStorage.removeItem("token");
      localStorage.setItem("role", data.role);
      localStorage.setItem("username", data.username);
      if (data.ultimo_manifiesto_id) {
        localStorage.setItem("manifiesto_id", data.ultimo_manifiesto_id.toString());
      } else {
        localStorage.removeItem("manifiesto_id");
      }

      // La cuenta de reparto entra directo a su ruta: no tiene nada que hacer
      // en el listado de manifiestos.
      window.location.href =
        data.role === "repartidor" ? "/mi-ruta" : "/manifiestos";
    } catch (err: any) {
      setError(err.response?.data?.detail || "Error al iniciar sesión");
      setCargando(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-4">
      {/* Halo azul muy suave detrás de la tarjeta, en la línea de la marca. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm">
        <div className="text-center mb-8">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
            <Package className="h-7 w-7 text-primary" />
          </div>
          <h1 className="mb-2 text-3xl font-bold text-slate-900">Manifiesto</h1>
          <p className="text-slate-600">Inicia sesión para continuar</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          {error && (
            <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200">
              {error}
            </div>
          )}
          <div>
            <label htmlFor="usuario" className="block text-sm font-medium text-slate-700 mb-1">
              Usuario
            </label>
            <input
              id="usuario"
              name="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              // En el móvil el teclado pone mayúscula inicial y corrige lo que
              // se escribe. El usuario distingue mayúsculas, así que se apagan.
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              spellCheck={false}
              enterKeyHint="next"
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="Tu usuario"
              required
            />
          </div>
          <div>
            <label htmlFor="contrasena" className="block text-sm font-medium text-slate-700 mb-1">
              Contraseña
            </label>
            <input
              id="contrasena"
              name="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="current-password"
              spellCheck={false}
              enterKeyHint="go"
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="••••••••"
              required
            />
          </div>
          <button
            type="submit"
            disabled={cargando}
            className="w-full bg-primary hover:bg-primary/90 text-white font-medium py-2.5 rounded-lg transition-colors disabled:opacity-60"
          >
            {cargando ? "Entrando…" : "Entrar"}
          </button>
        </form>
      </div>
    </div>
  );
}
