// `npm run test:email -- <address>`: runs tests/email/enviar-prueba.mts with the "server-only" stub on NODE_PATH.
import { spawnSync } from "node:child_process";
import path from "node:path";

const here = import.meta.dirname;
const result = spawnSync(
  process.execPath,
  ["--import", "./tests/db/register.mjs", "--import", "tsx", "tests/email/enviar-prueba.mts", ...process.argv.slice(2)],
  { cwd: path.resolve(here, "..", ".."), stdio: "inherit", env: { ...process.env, NODE_PATH: path.join(here, "stubs") } },
);
process.exit(result.status ?? 1);
