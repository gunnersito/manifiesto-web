from typing import Literal

from fastapi import APIRouter, HTTPException, Depends
from psycopg2 import IntegrityError
from pydantic import BaseModel, Field
from app.core.database import encriptar_password, get_db_connection
from app.api.routes.manifiestos import (
    verificar_admin,
    verificar_lector,
    verificar_repartidor,
)

router = APIRouter(prefix="/usuarios", tags=["Usuarios"])

# Roles posibles. "repartidor" es una cuenta con perfil de reparto: ve solo lo
# asignado al nombre de la columna usuarios.repartidor.
Rol = Literal["admin", "guest", "repartidor"]

class UsuarioCreate(BaseModel):
    username: str
    password: str = Field(min_length=8, max_length=72)
    role: Rol = "guest"
    repartidor: str | None = None

class UsuarioUpdate(BaseModel):
    password: str | None = Field(default=None, min_length=8, max_length=72)
    role: Rol | None = None
    repartidor: str | None = None

class PasswordUpdate(BaseModel):
    password: str = Field(min_length=8, max_length=72)

class ManifiestoSeleccionado(BaseModel):
    manifiesto_id: int | None


def _vincular_repartidor(nombre: str | None, username: str | None = None) -> str:
    """
    Valida el repartidor que se le asigna a una cuenta y lo devuelve limpio.

    Tiene que existir en `repartidores` (los mismos que se dan de alta en Rutas)
    y no puede estar ya vinculado a otra cuenta.
    """
    nombre = (nombre or "").strip()
    if not nombre:
        raise HTTPException(status_code=400, detail="Elige el repartidor del usuario")

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT 1 FROM repartidores WHERE nombre = %s", (nombre,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Ese repartidor no existe")

        cursor.execute("SELECT username FROM usuarios WHERE repartidor = %s", (nombre,))
        fila = cursor.fetchone()
    finally:
        cursor.close()
        conn.close()

    if fila and fila[0] != username:
        raise HTTPException(
            status_code=409,
            detail=f"Ese repartidor ya tiene la cuenta «{fila[0]}»",
        )
    return nombre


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
        cursor.execute("SELECT username, role, repartidor FROM usuarios")
        rows = cursor.fetchall()
        return [
            {"username": r[0], "role": r[1], "repartidor": r[2]} for r in rows
        ]
    finally:
        cursor.close()
        conn.close()


@router.post("")
@router.post("/", include_in_schema=False)
def crear_usuario(user: UsuarioCreate, admin: dict = Depends(verificar_admin)):
    # Un repartidor solo tiene sentido en las cuentas de reparto: no se acepta
    # que se cuele en un admin o un guest y se pierda sin avisar.
    if user.repartidor is not None and user.role != "repartidor":
        raise HTTPException(
            status_code=400,
            detail="Solo los usuarios con rol repartidor llevan repartidor",
        )

    # El vínculo se comprueba antes de tocar la tabla: si el repartidor no
    # existe o ya tiene cuenta, no se crea nada.
    repartidor = (
        _vincular_repartidor(user.repartidor) if user.role == "repartidor" else None
    )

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
            "INSERT INTO usuarios (username, password, role, repartidor) "
            "VALUES (%s, %s, %s, %s)",
            (user.username, hashed_pwd, user.role, repartidor),
        )
        conn.commit()
        return {"message": "Usuario creado exitosamente"}
    except IntegrityError:
        # Carrera con otra petición: el índice único del repartidor decide.
        conn.rollback()
        raise HTTPException(
            status_code=409, detail="Ese repartidor ya tiene una cuenta"
        )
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
        cursor.execute(
            "SELECT role, repartidor FROM usuarios WHERE username = %s", (username,)
        )
        actual = cursor.fetchone()
        if not actual:
            raise HTTPException(status_code=404, detail="Usuario no encontrado")
        rol_actual, repartidor_actual = actual

        # Un repartidor en un rol que no es de reparto no tiene sentido.
        if data.repartidor is not None and (data.role or rol_actual) != "repartidor":
            raise HTTPException(
                status_code=400,
                detail="Solo los usuarios con rol repartidor llevan repartidor",
            )

        # Actualizar contraseña (si se envió)
        if data.password:
            hashed_pwd = encriptar_password(data.password)
            cursor.execute("UPDATE usuarios SET password = %s WHERE username = %s", (hashed_pwd, username))

        nuevo_rol = data.role or rol_actual
        if nuevo_rol == "repartidor":
            if data.repartidor is not None:
                nuevo_repartidor = _vincular_repartidor(data.repartidor, username)
            elif repartidor_actual:
                # Si no mandan otro, se conserva el vínculo que ya tenía.
                nuevo_repartidor = _vincular_repartidor(repartidor_actual, username)
            elif data.role == "repartidor":
                raise HTTPException(
                    status_code=400, detail="Elige el repartidor del usuario"
                )
            else:
                # Cambio de contraseña de una cuenta cuyo repartidor se borró:
                # se deja sin perfil en vez de bloquear la edición.
                nuevo_repartidor = None
        else:
            # Al dejar de ser repartidor se suelta el perfil, para que el índice
            # único no retenga el nombre.
            nuevo_repartidor = None

        if nuevo_rol != rol_actual or nuevo_repartidor != repartidor_actual:
            cursor.execute(
                "UPDATE usuarios SET role = %s, repartidor = %s WHERE username = %s",
                (nuevo_rol, nuevo_repartidor, username),
            )

        conn.commit()
        return {"message": "Usuario actualizado exitosamente"}
    except IntegrityError:
        # Otra petición vinculó ese repartidor entre la comprobación y el
        # UPDATE: el índice único decide y se avisa como conflicto.
        conn.rollback()
        raise HTTPException(
            status_code=409, detail="Ese repartidor ya tiene una cuenta"
        )
    finally:
        cursor.close()
        conn.close()


@router.get("/perfil/repartidor")
def mi_repartidor(user: dict = Depends(verificar_repartidor)):
    """Quién es esta cuenta como repartidor. El nombre sale de la sesión."""
    return {"username": user.get("sub"), "repartidor": user["repartidor"]}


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
