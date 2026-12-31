#!/usr/bin/env node
/**
 * Checks hunts against docs/HUNT_QUALITY_RUBRIC.md.
 *
 *   node scripts/check-hunt-quality.mjs hunt.json          readable report
 *   node scripts/check-hunt-quality.mjs hunt.json --json   machine output
 *
 * The file holds one hunt, a list of hunts, or {"hunts": [...]}.
 * Exit code: 0 no gate failed, 1 a gate failed, 2 the input could not be read.
 *
 * Needs Node 22.15+ and `npm ci`. The checker is the app's own TypeScript,
 * compiled in memory with the repo's typescript package.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import * as nodeModule from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = new URL("../src/", import.meta.url);

function loadChecker() {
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
  return import(new URL("lib/hunts/quality/index.ts", SRC).href);
}

function readHunts(path) {
  const data = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.hunts) ? data.hunts : [data];
}

const where = (stopIndex) => (stopIndex === null ? "Hunt" : `Stop ${stopIndex + 1}`);

function printFindings(heading, findings) {
  if (findings.length === 0) return;
  console.log(`\n  ${heading}`);
  for (const f of findings) {
    const measured = f.measured === null ? "" : ` (${f.measured})`;
    console.log(`  - ${where(f.stopIndex)} [${f.rule}]${measured}\n      ${f.fix}`);
  }
}

/** Asks each question once, with the stops it applies to. */
function printQuestions(questions) {
  const stopsFor = new Map();
  for (const { id, stopIndex, question } of questions) {
    const line = `[${id}] ${question}`;
    stopsFor.set(line, [...(stopsFor.get(line) ?? []), stopIndex]);
  }
  console.log("\n  Needs a reader");
  for (const [line, stops] of stopsFor) {
    const who = stops.length === 1 ? where(stops[0]) : `Stops ${stops.map((s) => s + 1).join(", ")}`;
    console.log(`  - ${who} ${line}`);
  }
}

const STATUS = {
  fail: "FAIL: at least one gate failed",
  needs_review: "NEEDS REVIEW: no gate failed, but code could not confirm everything",
  pass: "PASS: every gate passed",
};

function printReport(report) {
  const bySeverity = (severity) => report.findings.filter((f) => f.severity === severity);
  console.log(`\n${report.title || "(untitled hunt)"}`);
  console.log(`  ${STATUS[report.status]}`);
  console.log(`  Playability ${report.playability.score ?? "n/a"}/100   Personality ${report.personality.score ?? "n/a"}/100 (text signs only)`);
  printFindings("Must fix", bySeverity("gate"));
  printFindings("Would raise a score", bySeverity("score"));
  printFindings("Worth knowing", bySeverity("info"));
  printQuestions(report.needsJudge);
}

async function main() {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith("--"));
  const unknown = args.filter((a) => a.startsWith("--") && a !== "--json");
  if (files.length !== 1 || unknown.length > 0) {
    throw new Error("Usage: node scripts/check-hunt-quality.mjs <hunts.json> [--json]");
  }
  const { checkHunt, normalizeHunt } = await loadChecker();
  const hunts = readHunts(files[0]).map(normalizeHunt);
  if (hunts.length === 0) throw new Error("The file holds no hunts.");
  const errors = hunts.flatMap((h, i) => (h.ok ? [] : h.errors.map((e) => `Hunt ${i + 1}: ${e}`)));
  if (errors.length > 0) throw new Error(`The hunt JSON is not valid.\n${errors.join("\n")}`);

  const reports = hunts.map((h) => checkHunt(h.draft));
  if (args.includes("--json")) console.log(JSON.stringify(reports, null, 2));
  else reports.forEach(printReport);
  return reports.some((r) => r.status === "fail") ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
