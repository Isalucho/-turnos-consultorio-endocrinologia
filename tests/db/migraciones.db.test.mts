// Like Utopía's InstalacionTests: the schema never changes without a migration.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { after, describe, it } from "node:test";

import { prisma } from "./harness.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const prismaCli = path.join(root, "node_modules", "prisma", "build", "index.js");

after(() => prisma.$disconnect());

describe("migraciones", () => {
  it("todas las migraciones están aplicadas en la base de pruebas", () => {
    const out = execFileSync(process.execPath, [prismaCli, "migrate", "status"], {
      cwd: root,
      env: process.env,
      encoding: "utf8",
    });
    assert.match(out, /Database schema is up to date/);
  });

  it("el modelo (schema.prisma) no tiene cambios sin su migración", () => {
    const sql = execFileSync(
      process.execPath,
      [prismaCli, "migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script"],
      { cwd: root, env: process.env, encoding: "utf8" },
    );
    assert.match(sql.trim(), /^-- This is an empty migration\.$/, `falta una migración para:\n${sql}`);
  });

  it("las protecciones que Prisma no maneja siguen en la base: RLS e índices únicos parciales", async () => {
    const rls = await prisma.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`;
    assert.deepEqual(rls.map((r) => r.relname), [], "todas las tablas tienen que tener RLS activado");

    const indexes = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexdef ILIKE '%UNIQUE%WHERE%'`;
    const names = indexes.map((i) => i.indexname);
    assert.ok(names.includes("User_dni_paciente_key"), "DNI único entre pacientes");
    assert.ok(names.some((n) => /appointment/i.test(n)), "un solo turno confirmado por horario");
  });
});
