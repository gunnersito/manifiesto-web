import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Todo lo que no sea el login exige sesión. La cookie `sesion` no contiene el
// token (ese es httpOnly y vive en el dominio de la API): solo marca que hay
// sesión abierta, y la API sigue siendo quien valida el token.
const RUTAS_PUBLICAS = ['/login'];

// Pantallas de un solo rol: aunque el enlace no esté en el menú, tampoco se
// abren escribiendo la URL. La API sigue siendo la que corta los datos.
// "/" es la pantalla de subir: el invitado y el reparto no suben manifiestos,
// así que se les manda a su lista en vez de abrir un formulario que iba a fallar.
const SOLO_ADMIN = ['/rutas', '/'];
const SOLO_REPARTO_Y_ADMIN = ['/mi-ruta'];

function coincide(pathname: string, ruta: string) {
  return pathname === ruta || pathname.startsWith(`${ruta}/`);
}

function esRutaPublica(pathname: string) {
  return RUTAS_PUBLICAS.some((ruta) => coincide(pathname, ruta));
}

// Si la cookie de rol no está (sesión antigua), no se bloquea: el menú y la
// API siguen mandando.
function rolSinPermiso(pathname: string, rol: string | undefined) {
  if (!rol) return false;
  if (SOLO_ADMIN.some((ruta) => coincide(pathname, ruta))) return rol !== 'admin';
  if (SOLO_REPARTO_Y_ADMIN.some((ruta) => coincide(pathname, ruta)))
    return rol === 'guest';
  return false;
}

// Cada rol vuelve a su pantalla de inicio, no a una que no tiene en el menú.
function inicioDelRol(rol: string | undefined) {
  return rol === 'repartidor' ? '/mi-ruta' : '/manifiestos';
}

export function middleware(request: NextRequest) {
  const sesion = request.cookies.get('sesion')?.value;
  const rol = request.cookies.get('role')?.value;
  const { pathname } = request.nextUrl;
  const publica = esRutaPublica(pathname);

  if (!sesion && !publica) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    return NextResponse.redirect(url);
  }

  if (sesion && publica) {
    return NextResponse.redirect(new URL('/manifiestos', request.url));
  }

  if (sesion && rolSinPermiso(pathname, rol)) {
    return NextResponse.redirect(new URL(inicioDelRol(rol), request.url));
  }

  return NextResponse.next();
}

export const config = {
  // Los archivos estáticos (con extensión) no necesitan sesión.
  matcher: ['/((?!api|_next/static|_next/image|.*\\.[\\w]+$).*)'],
};
