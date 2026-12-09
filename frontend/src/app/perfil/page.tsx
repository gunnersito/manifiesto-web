"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Cookies from "js-cookie";
import {
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  ArrowLeft,
  Eye,
  EyeOff,
  CheckCircle,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useManifiesto } from "@/contexts/ManifiestoContext";
import {
  api,
  descargarMiManifiestoExcel,
  descargarMiRutaCompletaExcel,
} from "@/lib/api";
import { toast } from "sonner";

export default function PerfilPage() {
  const router = useRouter();
  const { manifiestoId } = useManifiesto();
  const [username, setUsername] = useState("");
  const [esRepartidor, setEsRepartidor] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [descargandoTodo, setDescargandoTodo] = useState(false);
  const [descargandoManifiesto, setDescargandoManifiesto] = useState(false);

  useEffect(() => {
    const u = localStorage.getItem("username");
    if (!u) router.push("/login");
    else setUsername(u);
    setEsRepartidor(Cookies.get("role") === "repartidor");
  }, [router]);

  const handleDescargarTodo = async () => {
    if (!manifiestoId) return;
    setDescargandoTodo(true);
    try {
      await descargarMiRutaCompletaExcel(manifiestoId);
      toast.success("Excel de tus provincias descargado.");
    } catch (err: unknown) {
      // El error llega como blob, así que se mira el código, no el mensaje.
      const estado = (err as { response?: { status?: number } }).response?.status;
      toast.error(
        estado === 404
          ? "No tienes provincias asignadas en este manifiesto."
          : "No se pudo descargar el Excel de tus provincias."
      );
    } finally {
      setDescargandoTodo(false);
    }
  };

  const handleDescargarManifiesto = async () => {
    if (!manifiestoId) return;
    setDescargandoManifiesto(true);
    try {
      await descargarMiManifiestoExcel(manifiestoId);
      toast.success("Manifiesto descargado.");
    } catch (err: unknown) {
      const estado = (err as { response?: { status?: number } }).response?.status;
      toast.error(
        estado === 404
          ? "No tienes municipios asignados en este manifiesto."
          : "No se pudo descargar el manifiesto."
      );
    } finally {
      setDescargandoManifiesto(false);
    }
  };

  const handleCambiarPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Las contraseñas no coinciden.");
      return;
    }
    setLoading(true);
    try {
      await api.put("/usuarios/perfil/password", { password });
      setSuccess(true);
      setPassword("");
      setConfirmPassword("");
      setTimeout(() => setSuccess(false), 3000);
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Error al cambiar contraseña");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-12 px-4">
      <Link href="/" className="inline-flex items-center gap-2 text-slate-600 hover:text-primary mb-6">
        <ArrowLeft className="w-4 h-4" /> Volver al inicio
      </Link>

      {esRepartidor && (
        <div className="mb-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
          <div className="flex items-center gap-3 mb-4 border-b border-slate-100 pb-4">
            <div className="bg-primary/10 p-3 rounded-full">
              <Truck className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Mis entregas</h2>
              <p className="text-slate-500 text-sm">
                Descarga en un solo Excel todos los HBL de las provincias y
                municipios que tienes asignados.
              </p>
            </div>
          </div>

          <Button
            onClick={handleDescargarTodo}
            disabled={descargandoTodo || !manifiestoId}
            className="flex items-center gap-2 bg-primary hover:bg-primary/90 !h-[42px]"
          >
            {descargandoTodo ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Descargar Excel de mis provincias
          </Button>
          {!manifiestoId && (
            <p className="text-xs text-slate-500 mt-2">
              Elige un manifiesto en el menú lateral para poder descargarlo.
            </p>
          )}

          <div className="mt-6 pt-6 border-t border-slate-100">
            <div className="flex items-center gap-3 mb-4">
              <div className="bg-primary/10 p-3 rounded-full">
                <FileSpreadsheet className="w-6 h-6 text-primary" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-900">Manifiesto</h2>
                <p className="text-slate-500 text-sm">
                  Excel completo de tu provincia o municipios asignados, con
                  una hoja por provincia y el resumen general.
                </p>
              </div>
            </div>

            <Button
              onClick={handleDescargarManifiesto}
              disabled={descargandoManifiesto || !manifiestoId}
              className="flex items-center gap-2 bg-primary hover:bg-primary/90 !h-[42px]"
            >
              {descargandoManifiesto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              Descargar manifiesto completo
            </Button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6 border-b border-slate-100 pb-4">
          <div className="bg-primary/10 p-3 rounded-full">
            <KeyRound className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Mi Perfil</h1>
            <p className="text-slate-500 text-sm">Hola, <b className="text-slate-700">{username}</b>. Cambia tu contraseña aquí.</p>
          </div>
        </div>

        {success && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center gap-2 text-green-700">
            <CheckCircle className="w-5 h-5" /> Contraseña actualizada correctamente.
          </div>
        )}

        <form onSubmit={handleCambiarPassword} className="space-y-4 max-w-sm">
          <div className="space-y-2">
            <Label>Nueva Contraseña</Label>
            <div className="relative">
              <Input
                required
                minLength={8}
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onInvalid={(e) =>
                  e.currentTarget.setCustomValidity(
                    "La contraseña debe tener al menos 8 caracteres."
                  )
                }
                onInput={(e) => e.currentTarget.setCustomValidity("")}
                placeholder="••••••••"
                // 👇 Borde rojo si no coinciden
                className={`!h-[42px] pr-10 ${
                  password && confirmPassword && password !== confirmPassword 
                    ? "border-red-500 focus-visible:ring-red-500" 
                    : ""
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Campo Confirmar Contraseña */}
          <div className="space-y-2">
            <Label>Confirmar Contraseña</Label>
            <Input
              required
              type={showPass ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite tu nueva contraseña"
              // 👇 Borde rojo si no coinciden
              className={`!h-[42px] ${
                password && confirmPassword && password !== confirmPassword 
                  ? "border-red-500 focus-visible:ring-red-500" 
                  : ""
              }`}
            />
            {/* 👇 Mensaje de error debajo del segundo campo 👇 */}
            {password && confirmPassword && password !== confirmPassword && (
              <p className="text-xs text-red-500 mt-1.5 font-medium">
                Las contraseñas no coinciden.
              </p>
            )}
          </div>

          <Button type="submit" disabled={loading} className="w-full bg-primary hover:bg-primary/90 !h-[42px] mt-2">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Actualizar Contraseña"}
          </Button>
        </form>
      </div>
    </div>
  );
}