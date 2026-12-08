"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Package } from "lucide-react";
import { loginRequest } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    try {
      const data = await loginRequest(username, password);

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
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 p-4">
      <div className="bg-white rounded-2xl shadow-lg border border-slate-200 p-8 w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="mb-2 flex items-center justify-center gap-2 text-3xl font-bold text-slate-900">
            <Package className="w-7 h-7 text-primary" />
            Manifiesto
          </h1>
          <p className="text-slate-600">Inicia sesión para continuar</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          {error && (
            <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200">
              {error}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Usuario</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="Tu usuario"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Contraseña</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
              placeholder="••••••••"
              required
            />
          </div>
          <button
            type="submit"
            className="w-full bg-primary hover:bg-primary/90 text-white font-medium py-2.5 rounded-lg transition-colors"
          >
            Entrar
          </button>
        </form>
      </div>
    </div>
  );
}