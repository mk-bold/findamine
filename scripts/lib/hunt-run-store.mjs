/**
 * The run folder of scripts/write-hunt.mjs. Each answer is a file of its own
 * and is never changed, so answers can come in side by side and a run can stop
 * at any point.
 */
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../", import.meta.url));
/** Git-ignored. */
export const RUNS = join(REPO, "hunt-runs");

const isInside = (folder, path) => {
  const way = relative(folder, path);
  return way === "" || (!way.startsWith("..") && !isAbsolute(way));
};

/** Writes the whole file or nothing. False when the file is already there. */
function createFile(path, text) {
  const draft = `${path}.${randomUUID()}.tmp`;
  writeFileSync(draft, text);
  try {
    linkSync(draft, path);
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  } finally {
    rmSync(draft, { force: true });
  }
}

const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** @param {string} dir the run folder */
export function huntRunStore(dir) {
  const root = resolve(dir);
  // The repo is public, and a run holds a real hunt's answers.
  if (isInside(REPO, root) && (!isInside(RUNS, root) || root === RUNS)) {
    throw new Error(`Keep runs out of the repo: use a folder under ${RUNS}, or one outside the repo.`);
  }
  const runFile = join(root, "run.json");
  const answers = join(root, "answers");
  const prompts = join(root, "prompts");
  return {
    create(run) {
      mkdirSync(answers, { recursive: true });
      mkdirSync(prompts, { recursive: true });
      if (!createFile(runFile, toJson(run))) throw new Error(`${root} already holds a run. Carry on with "next", or choose another folder.`);
    },
    run() {
      if (!existsSync(runFile)) throw new Error(`There is no run in ${root}. Begin one with "start".`);
      return JSON.parse(readFileSync(runFile, "utf8"));
    },
    submissions() {
      return readdirSync(answers)
        .filter((name) => name.endsWith(".json"))
        .map((name) => JSON.parse(readFileSync(join(answers, name), "utf8")));
    },
    addSubmission(submission) {
      const { piece, number } = submission;
      if (!createFile(join(answers, `${piece}.${number}.json`), toJson(submission))) {
        throw new Error(`Somebody else handed in answer ${number} for "${piece}" at the same moment. Nothing was stored; run "status".`);
      }
    },
    writePrompt(piece, tryNumber, text) {
      const path = join(prompts, `${piece}.${tryNumber}.md`);
      writeFileSync(path, `${text}\n`);
      return path;
    },
    writeResult(name, text) {
      const path = join(root, name);
      writeFileSync(path, text);
      return path;
    },
  };
}
