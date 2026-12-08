"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Trash2, UserPlus, Loader2, ShieldAlert, Edit2, Lock, Users, DollarSign, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  obtenerUsuarios,
  crearUsuario,
  eliminarUsuario,
  actualizarUsuario,
  obtenerRepartidores,
  obtenerTarifas,
  guardarTarifas,
  type UsuarioSistema,
} from "@/lib/api";
import { ORDEN_PROVINCIAS } from "@/lib/provincias";

// Cabeceras en el orden geográfico de la app (oeste → este), no alfabético.
function ordenarCabeceras(
  cabeceras: { provincia: string; municipio: string }[]
) {
  const clave = (texto: string) =>
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();

  return [...cabeceras].sort((a, b) => {
    const ia = ORDEN_PROVINCIAS.indexOf(clave(a.provincia));
    const ib = ORDEN_PROVINCIAS.indexOf(clave(b.provincia));
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.provincia.localeCompare(b.provincia);
  });
}

export default function ConfiguracionPage() {
  const router = useRouter();
  const [usuarios, setUsuarios] = useState<UsuarioSistema[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [esAdmin, setEsAdmin] = useState<boolean | null>(null);
  const [usuarioAEliminar, setUsuarioAEliminar] = useState<string | null>(null);

  // Etiquetas de reparto dadas de alta en Rutas, para vincular la cuenta.
  const [repartidores, setRepartidores] = useState<string[]>([]);

  // Formulario de creación
  const [nuevoUser, setNuevoUser] = useState({
    username: "",
    password: "",
    role: "guest",
    repartidor: "",
  });
  const [confirmPasswordCreate, setConfirmPasswordCreate] = useState("");
  const [creando, setCreando] = useState(false);

  // Estados para el Modal de Edición
  const [usuarioEditando, setUsuarioEditando] = useState<UsuarioSistema | null>(null);
  const [editPassword, setEditPassword] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editRepartidor, setEditRepartidor] = useState("");
  const [guardandoEdit, setGuardandoEdit] = useState(false);
  const [editPasswordConfirm, setEditPasswordConfirm] = useState("");

  const [showPassCreate, setShowPassCreate] = useState(false);
  const [showPassEdit, setShowPassEdit] = useState(false);

  // Tarifas por parada: precio en la cabecera provincial y en otro municipio.
  const [precioCabecera, setPrecioCabecera] = useState("");
  const [precioMunicipio, setPrecioMunicipio] = useState("");
  const [cabeceras, setCabeceras] = useState<
    { provincia: string; municipio: string }[]
  >([]);
  const [guardandoTarifas, setGuardandoTarifas] = useState(false);

  useEffect(() => {
    const role = localStorage.getItem("role");
    if (role !== "admin") {
      setEsAdmin(false);
      setTimeout(() => router.push("/"), 2000);
    } else {
      setEsAdmin(true);
      cargarUsuarios();
      cargarTarifas();
      cargarRepartidores();
    }
  }, [router]);

  const cargarRepartidores = async () => {
    try {
      setRepartidores(await obtenerRepartidores());
    } catch {
      // Sin la lista no se puede vincular un repartidor; el resto sigue igual.
    }
  };

  const cargarTarifas = async () => {
    try {
      const datos = await obtenerTarifas();
      setPrecioCabecera(String(datos.precio_cabecera));
      setPrecioMunicipio(String(datos.precio_municipio));
      setCabeceras(
        ordenarCabeceras(
          Object.entries(datos.cabeceras).map(([provincia, municipio]) => ({
            provincia,
            municipio,
          }))
        )
      );
    } catch (err: any) {
      toast.error("No se pudieron cargar las tarifas");
    }
  };

  const cargarUsuarios = async () => {
    setLoading(true);
    try {
      const data = await obtenerUsuarios();
      setUsuarios(data);
    } catch (err: any) {
      setError("Error al cargar usuarios. Verifica tus permisos.");
    } finally {
      setLoading(false);
    }
  };

    const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();

    if (nuevoUser.password !== confirmPasswordCreate) {
      toast.error("Las contraseñas no coinciden.");
      return;
    }

    if (nuevoUser.role === "repartidor" && !nuevoUser.repartidor) {
      toast.error("Elige a qué repartidor pertenece la cuenta.");
      return;
    }

    setCreando(true);
    try {
      await crearUsuario({
        username: nuevoUser.username,
        password: nuevoUser.password,
        role: nuevoUser.role,
        repartidor:
          nuevoUser.role === "repartidor" ? nuevoUser.repartidor : undefined,
      });
      toast.success(`Usuario ${nuevoUser.username} creado.`);
      setNuevoUser({ username: "", password: "", role: "guest", repartidor: "" });
      setConfirmPasswordCreate(""); // Limpiar
      cargarUsuarios();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Error al crear usuario");
    } finally {
      setCreando(false);
    }
  };

    const handleActualizarUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuarioEditando) return;

    // 👇 Validación de contraseñas
    if (editPassword && editPassword !== editPasswordConfirm) {
      toast.error("Las contraseñas no coinciden. Por favor, verifica.");
      return; // Detiene la ejecución aquí
    }

    if (editRole === "repartidor" && !editRepartidor) {
      toast.error("Elige a qué repartidor pertenece la cuenta.");
      return;
    }

    setGuardandoEdit(true);
    try {
      await actualizarUsuario(usuarioEditando.username, {
        password: editPassword || undefined,
        role: editRole,
        repartidor: editRole === "repartidor" ? editRepartidor : null,
      });
      toast.success(`Usuario ${usuarioEditando.username} actualizado.`);
      setUsuarioEditando(null);
      setEditPassword("");
      setEditPasswordConfirm(""); // Limpiar también el confirm
      cargarUsuarios();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Error al actualizar usuario");
    } finally {
      setGuardandoEdit(false);
    }
  };

  const handleGuardarTarifas = async (e: React.FormEvent) => {
    e.preventDefault();

    const cabecera = Number(precioCabecera.replace(",", "."));
    const municipio = Number(precioMunicipio.replace(",", "."));
    if (
      !Number.isFinite(cabecera) ||
      cabecera < 0 ||
      !Number.isFinite(municipio) ||
      municipio < 0
    ) {
      toast.error("Los precios tienen que ser números iguales o mayores que cero.");
      return;
    }

    const sinCabecera = cabeceras.filter((c) => !c.municipio.trim());
    if (sinCabecera.length > 0) {
      toast.error(
        `Falta la cabecera de ${sinCabecera.map((c) => c.provincia).join(", ")}.`
      );
      return;
    }

    setGuardandoTarifas(true);
    try {
      const datos = await guardarTarifas({
        precio_cabecera: cabecera,
        precio_municipio: municipio,
        cabeceras: cabeceras.map((c) => ({
          provincia: c.provincia,
          municipio: c.municipio.trim(),
        })),
      });
      setPrecioCabecera(String(datos.precio_cabecera));
      setPrecioMunicipio(String(datos.precio_municipio));
      setCabeceras(
        ordenarCabeceras(
          Object.entries(datos.cabeceras).map(([provincia, municipio]) => ({
            provincia,
            municipio,
          }))
        )
      );
      toast.success("Tarifas actualizadas.");
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "No se pudieron guardar las tarifas");
    } finally {
      setGuardandoTarifas(false);
    }
  };

  const handleEliminar = async () => {
    if (!usuarioAEliminar) return;

    try {
      await eliminarUsuario(usuarioAEliminar);
      cargarUsuarios();
    } catch (err: any) {
      toast.error(err.response?.data?.detail || "Error al eliminar");
    } finally {
      setUsuarioAEliminar(null);
    }
  };

  if (esAdmin === null) {
    return <div className="flex h-screen items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  if (!esAdmin) {
    return (
      <div className="flex h-screen flex-col items-center justify-center text-center px-4">
        <ShieldAlert className="w-16 h-16 text-red-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-900 mb-2">Acceso Denegado</h1>
        <p className="text-slate-600">Solo los administradores pueden ver esta página. Redirigiendo...</p>
      </div>
    );
  }

  return (
    <div className="w-full space-y-8 py-8 px-4">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Configuración</h1>
        <p className="text-slate-500 mt-1">Gestiona las tarifas y los accesos del sistema</p>
      </div>

      <form
        onSubmit={handleGuardarTarifas}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6"
      >
        <h2 className="text-xl font-semibold mb-1 flex items-center gap-2">
          <DollarSign className="w-5 h-5 text-primary" />
          Tarifas por parada
        </h2>
        <p className="text-sm text-slate-500 mb-4">
          Lo que se paga por cada parada. Al repartidor solo se le cuentan las
          paradas entregadas.
        </p>

        <div className="flex flex-col md:flex-row gap-4">
          <div className="flex-1 min-w-[180px]">
            <Label className="text-sm font-medium text-slate-700 mb-2 block">
              Parada en cabecera provincial (USD)
            </Label>
            <Input
              required
              type="number"
              min={0}
              step="0.01"
              value={precioCabecera}
              onChange={(e) => setPrecioCabecera(e.target.value)}
              className="!h-[42px] bg-white"
            />
          </div>
          <div className="flex-1 min-w-[180px]">
            <Label className="text-sm font-medium text-slate-700 mb-2 block">
              Parada en otro municipio (USD)
            </Label>
            <Input
              required
              type="number"
              min={0}
              step="0.01"
              value={precioMunicipio}
              onChange={(e) => setPrecioMunicipio(e.target.value)}
              className="!h-[42px] bg-white"
            />
          </div>
        </div>

        <div className="mt-6">
          <h3 className="text-sm font-semibold text-slate-700">
            Cabecera de cada provincia
          </h3>
          <p className="text-xs text-slate-500 mt-1 mb-3">
            Las paradas en ese municipio se cobran con el precio de cabecera
            provincial.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {cabeceras.map((cabecera, indice) => (
              <div key={cabecera.provincia} className="flex flex-col gap-1">
                <Label className="text-xs font-medium text-slate-600">
                  {cabecera.provincia}
                </Label>
                <Input
                  required
                  value={cabecera.municipio}
                  onChange={(e) =>
                    setCabeceras((actuales) =>
                      actuales.map((actual, posicion) =>
                        posicion === indice
                          ? { ...actual, municipio: e.target.value }
                          : actual
                      )
                    )
                  }
                  className="!h-[38px] bg-white"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <Button
            type="submit"
            disabled={guardandoTarifas}
            className="bg-primary hover:bg-primary/90 !h-[42px] px-6 font-medium"
          >
            {guardandoTarifas ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Save className="w-4 h-4 mr-2" /> Guardar tarifas
              </>
            )}
          </Button>
        </div>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
          <UserPlus className="w-5 h-5 text-primary" />
          Crear nuevo usuario
        </h2>

        <form onSubmit={handleCrearUsuario} className="flex flex-col md:flex-row gap-4 w-full">
          {/* Campo Usuario */}
          <div className="flex flex-col justify-end flex-1 min-w-[150px]">
            <Label className="text-sm font-medium text-slate-700 mb-2">Usuario</Label>
            <Input
              required
              value={nuevoUser.username}
              onChange={(e) => setNuevoUser({...nuevoUser, username: e.target.value})}
              placeholder="ej. juanperez"
              className="!h-[42px] bg-white"
            />
          </div>

          {/* Campo Contraseña */}
          <div className="flex flex-col justify-end flex-1 min-w-[150px]">
            <Label className="text-sm font-medium text-slate-700 mb-2">Contraseña</Label>
            <div className="relative">
              <Input
                required
                minLength={8}
                type={showPassCreate ? "text" : "password"}
                value={nuevoUser.password}
                onChange={(e) => setNuevoUser({...nuevoUser, password: e.target.value})}
                onInvalid={(e) =>
                  e.currentTarget.setCustomValidity(
                    "La contraseña debe tener al menos 8 caracteres."
                  )
                }
                onInput={(e) => e.currentTarget.setCustomValidity("")}
                placeholder="••••••••"
                className="!h-[42px] bg-white pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassCreate(!showPassCreate)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassCreate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-end flex-1 min-w-[150px]">
            <Label className="text-sm font-medium text-slate-700 mb-2">Confirmar Contraseña</Label>
            <Input
              required
              type={showPassCreate ? "text" : "password"}
              value={confirmPasswordCreate}
              onChange={(e) => setConfirmPasswordCreate(e.target.value)}
              placeholder="Repite la contraseña"
              className={`!h-[42px] bg-white ${confirmPasswordCreate && nuevoUser.password !== confirmPasswordCreate ? "border-red-500" : ""}`}
            />
          </div>

          {/* Campo Rol */}
          <div className="flex flex-col justify-end w-full md:w-[150px]">
            <Label className="text-sm font-medium text-slate-700 mb-2">Rol</Label>
            <Select
              value={nuevoUser.role}
              onValueChange={(v) =>
                setNuevoUser({
                  ...nuevoUser,
                  role: v || "guest",
                  repartidor: v === "repartidor" ? nuevoUser.repartidor : "",
                })
              }
            >
              <SelectTrigger className="w-full !h-[42px] bg-white px-3 py-2">
                <SelectValue placeholder="Selecciona" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="guest">guest</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
                <SelectItem value="repartidor">repartidor</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Solo para el rol repartidor: a qué etiqueta de Rutas pertenece */}
          {nuevoUser.role === "repartidor" && (
            <div className="flex flex-col justify-end flex-1 min-w-[170px]">
              <Label className="text-sm font-medium text-slate-700 mb-2">
                Repartidor
              </Label>
              <Select
                value={nuevoUser.repartidor}
                onValueChange={(v) =>
                  setNuevoUser({ ...nuevoUser, repartidor: v || "" })
                }
              >
                <SelectTrigger className="w-full !h-[42px] bg-white px-3 py-2">
                  <SelectValue placeholder="Elige el repartidor" />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {repartidores.length === 0 ? (
                    <SelectItem value="__sin_repartidores__" disabled>
                      No hay repartidores en Rutas
                    </SelectItem>
                  ) : (
                    repartidores.map((nombre) => (
                      <SelectItem key={nombre} value={nombre}>
                        {nombre}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Botón Crear */}
          <div className="flex flex-col justify-end pb-[2px]">
            <Button
              type="submit"
              disabled={creando}
              className="bg-primary hover:bg-primary/90 !h-[42px] px-6 font-medium"
            >
              {creando ? <Loader2 className="w-4 h-4 animate-spin" /> : "Crear"}
            </Button>
          </div>
        </form>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <Users className="w-5 h-5 text-slate-600" />
            Usuarios registrados
          </h2>
        </div>

        {loading ? (
          <div className="p-12 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
        ) : error ? (
          <div className="p-6 text-red-600 bg-red-50">{error}</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-6 py-4 font-semibold text-slate-700">Usuario</th>
                <th className="px-6 py-4 font-semibold text-slate-700">Rol</th>
                <th className="px-6 py-4 font-semibold text-slate-700">Repartidor</th>
                <th className="px-6 py-4 font-semibold text-slate-700 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.username} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                  <td className="px-6 py-4 font-medium text-slate-900">{u.username}</td>
                  <td className="px-6 py-4">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                      u.role === 'admin'
                        ? 'bg-primary/10 text-primary'
                        : u.role === 'repartidor'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}>
                      {u.role.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-slate-600">
                    {u.repartidor ?? "—"}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {u.username === "admin" ? (
                      <span
                        className="inline-flex p-2 text-slate-300"
                        title="Usuario protegido: no se puede editar ni eliminar"
                      >
                        <Lock className="w-4 h-4" />
                        <span className="sr-only">Protegido</span>
                      </span>
                    ) : (
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => {
                            setUsuarioEditando(u);
                            setEditRole(u.role);
                            setEditRepartidor(u.repartidor ?? "");
                            setEditPassword("");
                            setEditPasswordConfirm("");
                          }}
                          className="p-2 text-slate-400 hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
                          title="Editar usuario"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                            onClick={() => setUsuarioAEliminar(u.username)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Eliminar usuario"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {usuarios.length === 0 && (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-slate-500">No hay usuarios registrados.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* MODAL DE EDICIÓN */}
      <Modal
        isOpen={usuarioEditando !== null}
        onClose={() => setUsuarioEditando(null)}
        title={`Editar a ${usuarioEditando?.username ?? ""}`}
      >
        <form onSubmit={handleActualizarUsuario} className="space-y-4">
          <div>
            <Label className="mb-2 block">Nueva contraseña (opcional)</Label>
            <div className="relative">
              <Input
                minLength={8}
                type={showPassEdit ? "text" : "password"}
                placeholder="Dejar en blanco para no cambiar"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                onInvalid={(e) =>
                  e.currentTarget.setCustomValidity(
                    "La contraseña debe tener al menos 8 caracteres."
                  )
                }
                onInput={(e) => e.currentTarget.setCustomValidity("")}
                className={`bg-white !h-[42px] pr-10 ${
                  editPassword && editPasswordConfirm && editPassword !== editPasswordConfirm
                    ? "border-red-500 focus-visible:ring-red-500"
                    : ""
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassEdit(!showPassEdit)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassEdit ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Campo Confirmar Contraseña (solo aparece si se escribe algo en el primero) */}
          {editPassword && (
            <div>
              <Label className="mb-2 block">Confirmar contraseña</Label>
              <Input
                type="password"
                placeholder="Repite la nueva contraseña"
                value={editPasswordConfirm}
                onChange={(e) => setEditPasswordConfirm(e.target.value)}
                className={`bg-white !h-[42px] ${
                  editPassword && editPasswordConfirm && editPassword !== editPasswordConfirm
                    ? "border-red-500 focus-visible:ring-red-500"
                    : ""
                }`}
              />
              {editPassword && editPasswordConfirm && editPassword !== editPasswordConfirm && (
                <p className="text-xs text-red-500 mt-1.5 font-medium">
                  Las contraseñas no coinciden.
                </p>
              )}
            </div>
          )}
          <div>
            <Label className="mb-2 block">Rol</Label>
            <Select
              value={editRole}
              onValueChange={(v) => {
                const rol = v || "guest";
                setEditRole(rol);
                if (rol !== "repartidor") setEditRepartidor("");
              }}
            >
              <SelectTrigger className="w-full !h-[42px] bg-white px-3 py-2">
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectItem value="guest">guest</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
                <SelectItem value="repartidor">repartidor</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {editRole === "repartidor" && (
            <div>
              <Label className="mb-2 block">Repartidor</Label>
              <Select
                value={editRepartidor}
                onValueChange={(v) => setEditRepartidor(v || "")}
              >
                <SelectTrigger className="w-full !h-[42px] bg-white px-3 py-2">
                  <SelectValue placeholder="Elige el repartidor" />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {repartidores.map((nombre) => (
                    <SelectItem key={nombre} value={nombre}>
                      {nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={() => setUsuarioEditando(null)} className="!h-[42px]">
              Cancelar
            </Button>
            <Button type="submit" disabled={guardandoEdit} className="bg-primary hover:bg-primary/90 !h-[42px]">
              {guardandoEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : "Guardar cambios"}
            </Button>
          </div>
        </form>
      </Modal>
      {/* Modal de Confirmación de Eliminación */}
      <Modal
          isOpen={usuarioAEliminar !== null}
          onClose={() => setUsuarioAEliminar(null)}
          title="Confirmar eliminación"
      >
        <p className="text-slate-600 mb-6">
          ¿Estás seguro de que quieres eliminar al usuario <b>{usuarioAEliminar}</b>? Esta acción no se puede deshacer.
        </p>
        <div className="flex justify-end gap-3">
          <button
              onClick={() => setUsuarioAEliminar(null)}
              className="px-4 py-2 text-slate-700 font-medium hover:bg-slate-100 rounded-lg transition-colors"
          >
            Cancelar
          </button>
          <button
              onClick={handleEliminar}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-medium rounded-lg transition-colors"
          >
            Eliminar
          </button>
        </div>
      </Modal>
    </div>
  );
}