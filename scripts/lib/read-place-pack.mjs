/** Reads and checks a place pack (docs/PLACE_PACKS.md). */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadAppModule } from "./load-app-module.mjs";

const PACKS = new URL("../../data/place-packs/", import.meta.url);

/** "byu-provo", or the path of a pack kept somewhere else. */
function packPath(pack) {
  if (pack.endsWith(".json")) return pack;
  if (!/^[a-z0-9-]+$/.test(pack)) throw new Error(`"${pack}" is not a pack id. Give an id like byu-provo, or the path of a .json file.`);
  return fileURLToPath(new URL(`${pack}.json`, PACKS));
}

/** @param {string} name a pack's id or path */
export async function readPlacePack(name) {
  const { checkPlacePack } = await loadAppModule("lib/hunts/places/place-pack.ts");
  const path = packPath(name);
  const { pack, errors } = checkPlacePack(JSON.parse(readFileSync(path, "utf8")), new Date().toISOString().slice(0, 10));
  if (errors.length > 0) throw new Error(`${path} has errors:\n${errors.join("\n")}`);
  return pack;
}
