/** Lets a script import the app's own TypeScript, compiled in memory with the repo's typescript package. Needs Node 22.15+. */
import { existsSync, readFileSync, statSync } from "node:fs";
import * as nodeModule from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SRC = new URL("../../src/", import.meta.url);

let registered = false;

function registerTypeScript() {
  if (registered) return;
  if (typeof nodeModule.registerHooks !== "function") throw new Error(`Node 22.15 or newer is needed; this is ${process.version}.`);
  const isFile = (url) => existsSync(url) && statSync(url).isFile();
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      const local = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), SRC)
        : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith(SRC.href)
          ? new URL(specifier, context.parentURL)
          : null;
      const file = local && [local.href, `${local.href}.ts`, `${local.href}/index.ts`].find((href) => isFile(new URL(href)));
      return file ? { url: file, shortCircuit: true } : next(specifier, context);
    },
    load(url, context, next) {
      if (!url.startsWith(SRC.href) || !url.endsWith(".ts")) return next(url, context);
      const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: "module", source: outputText, shortCircuit: true };
    },
  });
  registered = true;
}

/**
 * @param {string} path a module under src/, such as "lib/hunts/quality/index.ts"
 */
export function loadAppModule(path) {
  registerTypeScript();
  return import(new URL(path, SRC).href);
}
