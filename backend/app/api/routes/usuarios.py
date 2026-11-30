from typing import Literal

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from app.core.database import encriptar_password, get_db_connection
from app.api.routes.manifiestos import verificar_admin, verificar_lector

router = APIRouter(prefix="/usuarios", tags=["Usuarios"])

class UsuarioCreate(BaseModel):
    username: str
    password: str = Field(min_length=8, max_length=72)
    role: Literal["admin", "guest"] = "guest"

class UsuarioUpdate(BaseModel):
    password: str | None = Field(default=None, min_length=8, max_length=72)
    role: Literal["admin", "guest"] | None = None

class PasswordUpdate(BaseModel):
    password: str = Field(min_length=8, max_length=72)

class ManifiestoSeleccionado(BaseModel):
    manifiesto_id: int | None

# El listado se registra en "/usuarios" y en "/usuarios/": el frontend proxya
# /api con rewrites de Next, que no conserva la barra final, y un 307 de FastAPI
# apuntaría al backend real (otro origen, sin la cookie de sesión), lo que
# terminaría en un 401 y en el cierre de sesión automático del cliente.
@router.get("")
@router.get("/", include_in_schema=False)
def listar_usuarios(admin: dict = Depends(verificar_admin)):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT username, role FROM usuarios")
        rows = cursor.fetchall()
        return [{"username": r[0], "role": r[1]} for r in rows]
    finally:
        cursor.close()
        conn.close()


@router.post("")
@router.post("/", include_in_schema=False)
def crear_usuario(user: UsuarioCreate, admin: dict = Depends(verificar_admin)):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Verificar si existe
        cursor.execute("SELECT id FROM usuarios WHERE username = %s", (user.username,))
        if cursor.fetchone():
            raise HTTPException(status_code=400, detail="El usuario ya existe")

        # Encriptar y guardar
        hashed_pwd = encriptar_password(user.password)
        cursor.execute(
            "INSERT INTO usuarios (username, password, role) VALUES (%s, %s, %s)",
            (user.username, hashed_pwd, user.role)
        )
        conn.commit()
        return {"message": "Usuario creado exitosamente"}
    finally:
        cursor.close()
        conn.close()


@router.delete("/{username}")
def eliminar_usuario(username: str, admin: dict = Depends(verificar_admin)):
    if username == admin.get("sub"):
        raise HTTPException(status_code=400, detail="No puedes eliminarte a ti mismo")

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("DELETE FROM usuarios WHERE username = %s", (username,))
        conn.commit()

        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

        return {"message": "Usuario eliminado"}
    finally:
        cursor.close()
        conn.close()


@router.put("/{username}")
def actualizar_usuario(username: str, data: UsuarioUpdate, admin: dict = Depends(verificar_admin)):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        # Verificar si existe
        cursor.execute("SELECT id FROM usuarios WHERE username = %s", (username,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Usuario no encontrado")

        # Actualizar contraseña (si se envió)
        if data.password:
            hashed_pwd = encriptar_password(data.password)
            cursor.execute("UPDATE usuarios SET password = %s WHERE username = %s", (hashed_pwd, username))

        # Actualizar rol (si se envió)
        if data.role:
            cursor.execute("UPDATE usuarios SET role = %s WHERE username = %s", (data.role, username))

        conn.commit()
        return {"message": "Usuario actualizado exitosamente"}
    finally:
        cursor.close()
        conn.close()


@router.put("/perfil/password")
def actualizar_mi_password(data: PasswordUpdate, user: dict = Depends(verificar_lector)):
    username = user.get("sub")
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        hashed_pwd = encriptar_password(data.password)
        cursor.execute("UPDATE usuarios SET password = %s WHERE username = %s", (hashed_pwd, username))
        conn.commit()
        return {"message": "Contraseña actualizada"}
    finally:
        cursor.close()
        conn.close()

@router.put("/perfil/manifiesto-activo")
def actualizar_manifiesto_activo(data: ManifiestoSeleccionado, user: dict = Depends(verificar_lector)):
    username = user.get("sub")
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "UPDATE usuarios SET ultimo_manifiesto_id = %s WHERE username = %s",
            (data.manifiesto_id, username)
        )
        conn.commit()
        return {"message": "Manifiesto activo actualizado"}
    finally:
        cursor.close()
        conn.close()