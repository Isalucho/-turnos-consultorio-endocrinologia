// Read-only check of the live site: `npm run test:prod` (or pass another URL as argument).
// Never books, logs in or writes anything.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const SITE = (process.argv.find((a) => a.startsWith("https://")) ?? "https://dragracieladip.com.ar").replace(/\/+$/, "");
const get = (path, init) => fetch(`${SITE}${path}`, { redirect: "manual", ...init });

describe(`producción (${SITE})`, () => {
  it("las páginas públicas responden y la principal muestra los teléfonos", async () => {
    for (const path of ["/", "/turnos", "/privacidad", "/login", "/olvide-contrasena", "/robots.txt", "/sitemap.xml"]) {
      assert.equal((await get(path)).status, 200, path);
    }
    const home = await (await get("/")).text();
    assert.match(home, /3865734258/);
    assert.match(home, /3865862170/);
  });

  it("www también funciona", async () => {
    const res = await fetch(SITE.replace("https://", "https://www."));
    assert.equal(res.status, 200);
  });

  it("el panel sin sesión manda al login", async () => {
    for (const path of ["/admin", "/admin/turnos", "/admin/pacientes"]) {
      const res = await get(path);
      assert.ok([302, 303, 307, 308].includes(res.status), `${path}: ${res.status}`);
      assert.match(res.headers.get("location") ?? "", /\/login/);
    }
  });

  it("las direcciones viejas llevan a sacar turno", async () => {
    for (const path of ["/registro", "/turnos/mis-turnos"]) {
      const res = await get(path);
      assert.match(res.headers.get("location") ?? "", /\/turnos$/, path);
    }
  });

  it("cabeceras de seguridad y sin firma del servidor", async () => {
    const h = (await get("/")).headers;
    assert.equal(h.get("x-frame-options"), "DENY");
    assert.equal(h.get("x-content-type-options"), "nosniff");
    assert.match(h.get("strict-transport-security") ?? "", /max-age=/);
    assert.equal(h.get("x-powered-by"), null);
  });

  it("la reserva ofrece Subsidio de Salud y no IOMA", async () => {
    const today = new Date();
    for (let i = 1; i <= 14; i++) {
      const d = new Date(today.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      const html = await (await get(`/turnos?date=${d}`)).text();
      if (!html.includes('name="startTime"')) continue;
      assert.match(html, /Subsidio de Salud/);
      assert.doesNotMatch(html, /IOMA/);
      return;
    }
    assert.fail("no se encontró ningún día con horarios en las próximas 2 semanas");
  });

  it("un link de cancelación inventado no revela nada", async () => {
    const html = await (await get(`/turnos/cancelar/${"0".repeat(64)}`)).text();
    assert.match(html, /El link no es válido/);
  });
});
