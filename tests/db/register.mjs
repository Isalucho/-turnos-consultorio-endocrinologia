// Loaded with --import before the DB tests. "server-only" is provided by Next.js at build time and isn't a real
// package in node_modules, so outside Next it is resolved to an empty module.
import { register } from "node:module";

register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
        return next(specifier, context);
      }
    `),
);
