import { test, expect, type Page } from "@playwright/test";
import { stat } from "node:fs/promises";

// Todos los datos van por /api del propio frontend (proxy same-origin), así que
// estas pruebas también cubren que la cookie de sesión viaja bien.
async function entrar(page: Page) {
  await page.goto("/login");
  await page.getByPlaceholder("Tu usuario").fill(process.env.E2E_USER || "admin");
  await page
    .locator('input[type="password"]')
    .fill(process.env.E2E_PASSWORD || "clave-solo-para-pruebas");
  await page.getByRole("button", { name: "Entrar" }).click();

  // El login deja la cookie de sesión y entra en la lista de manifiestos.
  await expect(page).toHaveURL(/\/manifiestos$/);
}

// Un login correcto tiene que dejar la sesión guardada de verdad. Si la cookie
// httpOnly desaparece después de entrar (como pasaba en Safari al borrar
// `token`), la siguiente petición vuelve al login: por eso aquí se mira la
// cookie recién puesta, se recarga la página y se piden datos por /api.
test("después de entrar la sesión sigue viva y carga la lista", async ({ page, context }) => {
  await entrar(page);

  // El login deja dos cookies: `token` (httpOnly, la pone la API) y `sesion`
  // (la marca el navegador para que el middleware deje pasar).
  const cookies = await context.cookies();
  const token = cookies.find((c) => c.name === "token");
  expect(token, "el login no dejó la cookie httpOnly").toBeTruthy();
  expect(token!.httpOnly).toBe(true);
  expect(token!.value).not.toBe("");
  expect(cookies.some((c) => c.name === "sesion")).toBe(true);

  // La lista ya cargada no basta: al recargar, el middleware y la API vuelven
  // a pedir la cookie, que es cuando se nota si se perdió.
  await page.reload();
  await expect(page).toHaveURL(/\/manifiestos$/);
  await expect(page.getByText("Mis Manifiestos")).toBeVisible();
  await expect(page.getByText(/La sesión no se guardó o caducó/)).toHaveCount(0);

  // Datos por el proxy /api desde la propia página: si la cookie no viajase,
  // la API respondería 401 con «El navegador no envió la cookie de sesión».
  const estado = await page.evaluate(async () => {
    const respuesta = await fetch("/api/manifiestos/lista", {
      credentials: "same-origin",
    });
    const cuerpo = await respuesta.json().catch(() => null);
    return { status: respuesta.status, manifiestos: cuerpo?.manifiestos };
  });
  expect(estado.status).toBe(200);
  expect(Array.isArray(estado.manifiestos)).toBe(true);

  // Y sigue siendo la misma cookie: nadie la borró ni la pisó al entrar.
  const despues = await context.cookies();
  expect(despues.find((c) => c.name === "token")?.value).toBe(token!.value);
});

// Recorrido de humo contra la API y la web reales: sesión, resumen de
// provincias, HBLs de una parada y segunda página de registros.
// Los datos los siembra `e2e/seed_manifiesto.py`.
test("login → provincias → abrir parada → registros → página 2", async ({ page }) => {
  await entrar(page);

  // Resumen de provincias con los totales del manifiesto sembrado.
  await page.goto("/provincias");
  const tarjeta = page.getByRole("link", { name: /ARTEMISA/ });
  await expect(tarjeta).toContainText("18 HBLs");
  await expect(tarjeta).toContainText("3 paradas");
  await tarjeta.click();

  await expect(page).toHaveURL(/nombre=ARTEMISA/);

  // Abrir una parada carga sus HBLs desde el listado filtrado.
  const parada = page.getByRole("button", { name: /E2E PRIMERA UNO/ });
  await expect(parada).toContainText(/3\s*HBLs/);
  await parada.click();
  await expect(page.getByRole("cell", { name: "E2E-A01" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E-A02" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "E2E-A03" })).toBeVisible();

  // Registros: 20 HBLs en páginas de 15.
  await page.goto("/registros");
  await expect(page.getByText("Página 1 de 2")).toBeVisible();
  await expect(page.getByText("1-15 de 20")).toBeVisible();

  await page.getByRole("button", { name: "Página siguiente" }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(page.getByText("Página 2 de 2")).toBeVisible();
  await expect(page.getByText("16-20 de 20")).toBeVisible();
  // El último HBL solo aparece en la segunda página.
  await expect(page.getByText("E2E-G02", { exact: true }).first()).toBeVisible();
});

// El buscador de la ruta del admin mira también el remitente de cada parada.
// En el manifiesto sembrado «REMITENTE» no está en el municipio, la dirección,
// el destinatario ni los HBL: si el filtro pierde ese campo, no encuentra nada.
test("el buscador de Rutas encuentra una parada por el remitente", async ({ page }) => {
  await entrar(page);

  await page.goto("/rutas");
  const nombre = "E2E Reparto";
  const ficha = page.getByRole("button", { name: new RegExp(`^${nombre} `) });

  // El repartidor puede existir de una pasada anterior de la prueba.
  if ((await ficha.count()) === 0) {
    await page.getByLabel("Nombre del repartidor").fill(nombre);
    await page.getByRole("button", { name: "Añadir" }).click();
  }
  await expect(ficha).toBeVisible();

  // Su ruta necesita municipios: se asignan todos los de la provincia.
  await page.getByRole("combobox", { name: "Asignar todos a" }).click();
  await page.getByRole("option", { name: nombre, exact: true }).click();
  const confirmar = page.getByRole("button", { name: "Asignar todos" });
  if (await confirmar.isVisible().catch(() => false)) {
    await confirmar.click();
  }

  await ficha.click();
  const buscador = page.getByLabel("Buscar en la ruta");
  await expect(buscador).toBeVisible();
  await expect(page.getByText("3 de 3 paradas")).toHaveCount(0);

  await buscador.fill("REMITENTE");
  await expect(page.getByText("3 de 3 paradas")).toBeVisible();
  await expect(page.getByText(/Ninguna parada coincide/)).toHaveCount(0);
  await expect(page.getByText("CALLE PRIMERA NO. 100")).toBeVisible();

  // Un remitente que no existe deja la lista vacía.
  await buscador.fill("REMITENTE QUE NO EXISTE");
  await expect(page.getByText(/Ninguna parada coincide/)).toBeVisible();
});

// Cambiar el estado es solo del admin. El invitado consulta los registros,
// pero su pantalla no le ofrece el selector ni el botón de marcar la parada.
// La cuenta la crea `e2e/seed_manifiesto.py`.
test("el invitado consulta los registros y no cambia estados", async ({ page }) => {
  const usuario = process.env.E2E_GUEST_USER;
  const clave = process.env.E2E_GUEST_PASSWORD;
  // Si falta la cuenta, la prueba falla en vez de saltarse: así la CI no queda
  // en verde sin comprobar nada.
  expect(usuario, "Falta E2E_GUEST_USER").toBeTruthy();
  expect(clave, "Falta E2E_GUEST_PASSWORD").toBeTruthy();

  await page.goto("/login");
  await page.getByPlaceholder("Tu usuario").fill(usuario!);
  await page.locator('input[type="password"]').fill(clave!);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/manifiestos$/);

  // Registros: ve las filas (la lista no es una tabla) y el estado se lee,
  // no se cambia.
  await page.goto("/registros");
  await expect(
    page.getByRole("button", { name: "Ver historial de E2E-A01" })
  ).toBeVisible();
  await expect(page.locator('select[aria-label^="Estado del HBL"]')).toHaveCount(0);

  // Provincias: sin el selector ni el botón de marcar la parada entera.
  await page.goto("/provincias");
  await page.getByRole("link", { name: /ARTEMISA/ }).click();
  await page.getByRole("button", { name: /E2E PRIMERA UNO/ }).click();
  await expect(page.getByRole("cell", { name: "E2E-A01" })).toBeVisible();
  await expect(page.locator('select[aria-label^="Estado del HBL"]')).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Marcar toda la parada como Entregada/ })
  ).toHaveCount(0);

  // El pago sale de las tarifas del admin: el invitado no lo ve.
  await expect(page.getByText("Total a pagar")).toHaveCount(0);
  await expect(page.getByText("A pagar entregadas")).toHaveCount(0);
});

// La cuenta de reparto tiene su propia pantalla de descargas. No debe ver los
// bloques del admin (que bajan todas las provincias) y desde Mi ruta baja su
// Excel completo. La cuenta la crea `e2e/seed_manifiesto.py`.
test("el reparto no ve los bloques del admin y baja su Excel", async ({ page }) => {
  const usuario = process.env.E2E_REPARTIDOR_USER;
  const clave = process.env.E2E_REPARTIDOR_PASSWORD;
  // Sin la cuenta la prueba falla, no se salta: si un día la CI deja de pasar
  // las variables, la comprobación tiene que avisar en vez de quedar en verde.
  expect(usuario, "Falta E2E_REPARTIDOR_USER").toBeTruthy();
  expect(clave, "Falta E2E_REPARTIDOR_PASSWORD").toBeTruthy();

  await page.goto("/login");
  await page.getByPlaceholder("Tu usuario").fill(usuario!);
  await page.locator('input[type="password"]').fill(clave!);
  await page.getByRole("button", { name: "Entrar" }).click();

  // Entra directo a su ruta, no al listado de manifiestos.
  await expect(page).toHaveURL(/\/mi-ruta$/);

  // Exportar: los dos bloques suyos, ninguno del admin.
  await page.goto("/exportar");
  await expect(
    page.getByRole("button", { name: /Descargar Excel de mis provincias/ })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Descargar manifiesto completo/ })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Descargar Excel completo/ })
  ).toHaveCount(0);
  await expect(page.getByText("Exportar todas las provincias")).toHaveCount(0);
  await expect(page.getByText("Exportar por provincia")).toHaveCount(0);

  // Mi ruta: hay un solo botón para toda la ruta, el de compartir. El de
  // copiar todo se quitó para no repetir la misma acción dos veces.
  await page.goto("/mi-ruta");
  await expect(
    page.getByRole("button", { name: /Copiar todo para WhatsApp/ })
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Compartir por WhatsApp/ })
  ).toBeVisible();

  // Actualizar: el botón vuelve a su texto en cuanto termina. Si se queda en
  // «Actualizando…», el repartidor no sabe si la ruta está al día.
  const actualizar = page.getByRole("button", { name: /Actualizar/ });
  await actualizar.click();
  await expect(actualizar).toHaveText(/^Actualizar$/, { timeout: 20000 });
  await expect(page.getByText(/Ruta actualizada/)).toBeVisible();

  const boton = page.getByRole("button", { name: /Descargar todo el Excel/ });
  await expect(boton).toBeVisible();

  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    boton.click(),
  ]);

  expect(descarga.suggestedFilename()).toMatch(/\.xlsx$/);
  expect(await descarga.failure()).toBeNull();
  const ruta = await descarga.path();
  expect(ruta).toBeTruthy();
  expect((await stat(ruta!)).size).toBeGreaterThan(0);

  // Compartir por WhatsApp: no se puede abrir la hoja del teléfono en la CI,
  // así que se pone una que guarda lo que recibe. Lo que importa es que el
  // botón le entregue el mismo texto completo, no solo que se vea.
  await page.evaluate(() => {
    (window as unknown as { __compartido: ShareData | null }).__compartido =
      null;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (datos: ShareData) => {
        (
          window as unknown as { __compartido: ShareData | null }
        ).__compartido = datos;
      },
    });
  });
  expect(await page.evaluate(() => typeof navigator.share === "function")).toBe(
    true
  );

  await page.getByRole("button", { name: /Compartir por WhatsApp/ }).click();

  const leerCompartido = () =>
    page.evaluate(
      () =>
        (window as unknown as { __compartido: ShareData | null }).__compartido
          ?.text ?? ""
    );
  await expect.poll(leerCompartido, { timeout: 20000 }).toContain("GRANMA");

  const compartido = await leerCompartido();
  // Una cabecera por provincia, y paradas de las dos, no de una sola.
  expect(compartido.match(/^\*Ruta de .*\* · /gm) ?? []).toHaveLength(2);
  // Debajo de cada cabecera va el manifiesto y el día: dos mensajes de días
  // distintos tienen que poder distinguirse en el mismo grupo.
  expect(
    compartido.match(/^(?:.+\.xlsx · )?\d{2}\/\d{2}\/\d{4}$/gm) ?? []
  ).toHaveLength(2);
  expect(compartido).toContain("ARTEMISA");
  expect(compartido).toContain("GRANMA");
  expect(compartido).toContain("CALLE PRIMERA NO. 100");
  expect(compartido).toContain("CAMINO CUARTO NO. 400");
  expect(compartido).toContain("HBL:");
});

// Subir manifiestos es solo del admin. El invitado y el reparto no tienen esa
// pantalla: si escriben "/", el middleware los devuelve a su lista. Sin esta
// prueba, un cambio en el middleware o en la página podría devolverles el
// formulario y solo se notaría al enviar, con un 403.
async function entrarSinAdmin(page: Page, usuario: string, clave: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Tu usuario").fill(usuario);
  await page.locator('input[type="password"]').fill(clave);
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("el invitado no abre la pantalla de Subir y cae en Manifiestos", async ({ page }) => {
  const usuario = process.env.E2E_GUEST_USER;
  const clave = process.env.E2E_GUEST_PASSWORD;
  expect(usuario, "Falta E2E_GUEST_USER").toBeTruthy();
  expect(clave, "Falta E2E_GUEST_PASSWORD").toBeTruthy();

  await entrarSinAdmin(page, usuario!, clave!);
  await expect(page).toHaveURL(/\/manifiestos$/);

  // La pantalla de Subir no se abre: la ruta "/" lo devuelve a Manifiestos.
  await page.goto("/");
  await expect(page).toHaveURL(/\/manifiestos$/);
  await expect(page.getByRole("button", { name: /Subir y Procesar/ })).toHaveCount(0);
});

test("el reparto no abre la pantalla de Subir y cae en Mi ruta", async ({ page }) => {
  const usuario = process.env.E2E_REPARTIDOR_USER;
  const clave = process.env.E2E_REPARTIDOR_PASSWORD;
  expect(usuario, "Falta E2E_REPARTIDOR_USER").toBeTruthy();
  expect(clave, "Falta E2E_REPARTIDOR_PASSWORD").toBeTruthy();

  await entrarSinAdmin(page, usuario!, clave!);
  await expect(page).toHaveURL(/\/mi-ruta$/);

  // La pantalla de Subir no se abre: la ruta "/" lo devuelve a Mi ruta.
  await page.goto("/");
  await expect(page).toHaveURL(/\/mi-ruta$/);
  await expect(page.getByRole("button", { name: /Subir y Procesar/ })).toHaveCount(0);
});

// El repartidor marca un HBL como Entregada desde Mi ruta. El selector de cada
// HBL guarda el cambio y, al recargar, el estado sigue siendo Entregada.
test("el repartidor marca un HBL como Entregada desde Mi ruta", async ({ page }) => {
  const usuario = process.env.E2E_REPARTIDOR_USER;
  const clave = process.env.E2E_REPARTIDOR_PASSWORD;
  expect(usuario, "Falta E2E_REPARTIDOR_USER").toBeTruthy();
  expect(clave, "Falta E2E_REPARTIDOR_PASSWORD").toBeTruthy();

  await entrarSinAdmin(page, usuario!, clave!);
  await expect(page).toHaveURL(/\/mi-ruta$/);

  const tarjeta = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "ARTEMISA", exact: true }) });
  await expect(tarjeta).toBeVisible();
  await tarjeta.getByRole("button", { name: "Ver paradas" }).click();

  const selector = page.getByLabel("Estado del HBL E2E-A01");
  await expect(selector).toBeVisible();
  await expect(selector).toHaveValue("Pendiente");
  // El repartidor solo puede elegir Entregada o Devuelto Almacén; el estado
  // actual se muestra para que el selector no salga vacío.
  expect(await selector.locator("option").allTextContents()).toEqual([
    "Pendiente",
    "Entregada",
    "Devuelto Almacén",
  ]);

  await selector.selectOption("Entregada");
  await expect(page.getByText("E2E-A01: Entregada.")).toBeVisible();
  await expect(selector).toHaveValue("Entregada");

  // Al recargar se pide la ruta otra vez: el cambio quedó guardado en la API.
  await page.reload();
  const tarjetaRecargada = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "ARTEMISA", exact: true }) });
  await expect(tarjetaRecargada).toBeVisible();
  await tarjetaRecargada.getByRole("button", { name: "Ver paradas" }).click();
  await expect(page.getByLabel("Estado del HBL E2E-A01")).toHaveValue("Entregada");
});

// La exportación descarga un binario a través del proxy /api: si la cookie no
// llegase o la respuesta se rompiese, el navegador no recibiría el Excel.
test("exportación descarga el Excel por el proxy /api", async ({ page }) => {
  await entrar(page);

  await page.goto("/exportar");
  const boton = page.getByRole("button", { name: /Descargar Excel completo/ });
  await expect(boton).toBeVisible();

  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    boton.click(),
  ]);

  expect(descarga.suggestedFilename()).toMatch(/\.xlsx$/);
  expect(await descarga.failure()).toBeNull();

  const ruta = await descarga.path();
  expect(ruta).toBeTruthy();
  expect((await stat(ruta!)).size).toBeGreaterThan(0);
});
