import { api } from "./client";

export interface UsuarioSistema {
  username: string;
  role: string;
  // Solo en las cuentas con rol "repartidor": la etiqueta de reparto a la que
  // está vinculada la cuenta.
  repartidor?: string | null;
}

export const obtenerUsuarios = async () => {
  // Sin barra final, igual que el resto de rutas: con ella Next la normaliza con
  // un 308 y la redirección acaba fuera del origen del frontend, donde la cookie
  // httpOnly de la sesión no se envía (la API responde 401 y se cierra sesión).
  const res = await api.get('/usuarios');
  return res.data;
};

export const crearUsuario = async (data: any) => {
  const res = await api.post('/usuarios', data);
  return res.data;
};

export const eliminarUsuario = async (username: string) => {
  const res = await api.delete(`/usuarios/${username}`);
  return res.data;
};

export const actualizarUsuario = async (
  username: string,
  data: { password?: string, role?: string, repartidor?: string | null }
) => {
  const res = await api.put(`/usuarios/${username}`, data);
  return res.data;
};

// El repartidor de la cuenta que ha iniciado sesión.
export async function obtenerMiPerfilRepartidor(): Promise<{
  username: string;
  repartidor: string;
}> {
  const response = await api.get("/usuarios/perfil/repartidor");
  return response.data;
}
