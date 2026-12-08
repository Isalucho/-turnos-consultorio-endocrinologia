// `npm run test:db`: runs the database tests against the "consultorio-test" Supabase project (.env.test).
// Sets NODE_PATH so "server-only" resolves to the empty stub, then starts node's test runner.
import { spawnSync } from "node:child_process";
import path from "node:path";

const here = import.meta.dirname;
const files = process.argv.slice(2);

const result = spawnSync(
  process.execPath,
  [
    "--experimental-test-module-mocks",
    "--import",
    "./tests/db/register.mjs",
    "--import",
    "tsx",
    "--test",
    "--test-concurrency=1",
    ...(files.length ? files : ["tests/db/*.db.test.mts"]),
  ],
  {
    cwd: path.resolve(here, "..", ".."),
    stdio: "inherit",
    env: { ...process.env, NODE_PATH: path.join(here, "stubs") },
  },
);
process.exit(result.status ?? 1);
