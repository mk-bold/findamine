#!/usr/bin/env node
/**
 * Writes a hunt from a plan, one small piece at a time (docs/HUNT_WRITER.md).
 * It calls no model: it prints a prompt, and a coding agent brings the answer
 * back. No network and no database.
 *
 *   node scripts/write-hunt.mjs start --run hunt-runs/first --pack byu-provo --stops 5 --minutes 45 --seed 7
 *   node scripts/write-hunt.mjs next --run hunt-runs/first
 *   node scripts/write-hunt.mjs submit --run hunt-runs/first --piece premises --answer answer.json
 *
 * Exit code: 0 done, 1 the answer or the hunt isn't good enough yet, 2 the command is wrong.
 * Needs Node 22.15+ and `npm ci`.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { huntRunStore } from "./lib/hunt-run-store.mjs";
import { loadAppModule } from "./lib/load-app-module.mjs";
import { readPlacePack } from "./lib/read-place-pack.mjs";

const PROMPTS = new URL("../src/lib/hunts/writer/prompts/", import.meta.url);

const USAGE = `Usage: node scripts/write-hunt.mjs <command> --run <folder>

  start   --pack <id> --stops <4-8> --minutes <n> --seed <n>   and the other options of plan-hunt.mjs
  next    [--list]                         the prompts that can be worked on now, side by side
  submit  --piece <id> --answer <file|->   check an answer and store it; add --person if a person wrote it
  status                                   where the run stands
  finish                                   write hunt.json and report.md into the run folder`;

const print = (line = "") => console.log(line);
const writer = () => loadAppModule("lib/hunts/writer/index.ts");

async function promptTexts() {
  const { PROMPT_FILES } = await writer();
  return Object.fromEntries(PROMPT_FILES.map((name) => [name, readFileSync(new URL(`${name}.md`, PROMPTS), "utf8").replaceAll("\r\n", "\n")]));
}

async function start(store, rest) {
  const { parsePlanArgs, PLAN_USAGE } = await loadAppModule("lib/hunts/planner/options.ts");
  const parsed = parsePlanArgs(rest);
  if (!parsed.ok) throw new Error(`${parsed.error}\n\n${PLAN_USAGE}`);
  const { pack: name, request, count } = parsed.options;
  if (count !== 1) throw new Error("A run writes one hunt. Leave --count out, and start another run for another seed.");
  const pack = await readPlacePack(name);
  const { planHunts } = await loadAppModule("lib/hunts/planner/index.ts");
  const planned = planHunts(pack, request, 1);
  if (!planned.ok) {
    console.error(planned.error);
    return 1;
  }
  const [plan] = planned.plans;
  store.create({ runVersion: 1, plan, placeNames: pack.places.map((p) => p.name) });
  print(`Started ${plan.key}: ${plan.stops.map((s) => s.file.place).join(", ")}.`);
  print(`Now run "next".`);
  return 0;
}

async function next(store, { list }) {
  const { buildPrompt, surveyRun } = await writer();
  const run = store.run();
  const { pieces, complete } = surveyRun(run, store.submissions());
  const open = pieces.filter((p) => p.outcome.state === "open");
  if (open.length === 0) {
    print(complete ? `Every piece is in. Run "finish".` : `Nothing for the model to do. A person has to write: ${stuckIds(pieces).join(", ")}.`);
    return complete ? 0 : 1;
  }
  const prompts = await promptTexts();
  for (const { piece, outcome, story } of open) {
    const text = buildPrompt(run, piece, story, outcome.last, prompts);
    const path = store.writePrompt(piece.id, outcome.tries + 1, text);
    print(list ? `${piece.id}  try ${outcome.tries + 1}  ${path}` : `===== PIECE ${piece.id}, try ${outcome.tries + 1} =====\n\n${text}\n\n===== END ${piece.id} =====\n`);
  }
  return 0;
}

const stuckIds = (pieces) => pieces.filter((p) => p.outcome.state === "stuck").map((p) => p.piece.id);

async function submit(store, { piece, answer, person }) {
  if (!piece || !answer) throw new Error(`submit needs --piece and --answer.\n\n${USAGE}`);
  const { submitAnswer, triesLeft } = await writer();
  const raw = readFileSync(answer === "-" ? 0 : answer, "utf8").replace(/^\uFEFF/, "");
  const before = store.submissions();
  const result = submitAnswer(store.run(), before, { piece, raw, by: person ? "person" : "model" }, await promptTexts());
  if (!result.ok) throw new Error(result.error);
  const { submission } = result;
  store.addSubmission(submission);
  if (submission.accepted) {
    print(`${piece}: accepted.`);
    submission.notes.forEach((n) => print(`- ${n.text}`));
    return 0;
  }
  const left = triesLeft([...before, submission], piece);
  print(`${piece}: ${person ? "not accepted" : left > 0 ? `not accepted, ${left} ${left === 1 ? "try" : "tries"} left. "next" prints the prompt with these notes` : "out of tries"}.`);
  submission.notes.forEach((n) => print(`- [${n.level}] ${n.text}`));
  if (!person && left === 0) {
    const { surveyRun } = await writer();
    const { state } = surveyRun(store.run(), store.submissions()).pieces.find((p) => p.piece.id === piece).outcome;
    print(state === "done" ? "The best try was kept, and the report lists its notes." : "None can be used.");
  }
  return 1;
}

async function status(store) {
  const { surveyRun } = await writer();
  const run = store.run();
  const { pieces, complete } = surveyRun(run, store.submissions());
  print(`${run.plan.key}: ${pieces.length} pieces so far.`);
  for (const { piece, outcome } of pieces) {
    const flags = outcome.state === "done" && outcome.flags.length > 0 ? `, ${outcome.flags.length} notes for a person` : "";
    print(`  ${piece.id.padEnd(18)} ${outcome.state}${outcome.tries > 0 ? `, ${outcome.tries} of 3 tries` : ""}${flags}`);
  }
  print(complete ? `Every piece is in. Run "finish".` : `Run "next" for what comes now.`);
  return 0;
}

async function finish(store) {
  const { finishRun } = await writer();
  const result = finishRun(store.run(), store.submissions());
  if (!result.ok) {
    console.error(result.error);
    return 1;
  }
  const hunt = store.writeResult("hunt.json", `${JSON.stringify(result.file, null, 2)}\n`);
  const report = store.writeResult("report.md", result.report);
  print(`Wrote ${hunt}\nWrote ${report}\n\nCheck it with: node scripts/import-hunt.mjs "${hunt}"`);
  return 0;
}

const COMMANDS = {
  start: { run: start, options: null },
  next: { run: next, options: { list: { type: "boolean", default: false } } },
  submit: { run: submit, options: { piece: { type: "string" }, answer: { type: "string" }, person: { type: "boolean", default: false } } },
  status: { run: status, options: {} },
  finish: { run: finish, options: {} },
};

/** Takes `--run <folder>` out of the arguments, so the rest can go to the planner. */
function splitRun(args) {
  const at = args.indexOf("--run");
  const dir = at < 0 ? undefined : args[at + 1];
  if (!dir || dir.startsWith("--")) throw new Error(`Say which folder with --run.\n\n${USAGE}`);
  return { dir, rest: args.toSpliced(at, 2) };
}

async function main() {
  const [name, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, name ?? "")) throw new Error(USAGE);
  const command = COMMANDS[name];
  const { dir, rest } = splitRun(args);
  return command.run(huntRunStore(dir), command.options ? parseArgs({ args: rest, options: command.options }).values : rest);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
