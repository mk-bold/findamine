// Writes src/app/looks.generated.css from src/lib/themes/looks.ts.
// Run with `npm run looks:build` after changing a look colour or adding a
// solid stock fill (bg-red-600, bg-gray-800 and the like) to a component. A test fails while
// the checked-in file is stale.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { findSolidFillClasses, looksCss } from "../src/lib/themes/looks.ts";

const root = fileURLToPath(new URL("../src", import.meta.url));

/** Where the generated stylesheet lives. */
export const GENERATED_CSS = join(root, "app", "looks.generated.css");

/** Every .ts and .tsx under src/, except tests and the looks source itself. */
export function sourceFiles(dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !path.endsWith("lib/themes/looks.ts") ? [path] : [];
  });
}

/** The stylesheet for the source tree as it stands, and the fill classes it found. */
export function buildLooksCss() {
  const classes = sourceFiles().flatMap((file) => findSolidFillClasses(readFileSync(file, "utf8")));
  return { css: looksCss(classes), classes: [...new Set(classes)].sort() };
}

// Only write when run as a script, so the drift test can import this file.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { css, classes } = buildLooksCss();
  writeFileSync(GENERATED_CSS, css);
  console.log(`wrote ${GENERATED_CSS} (${classes.length} solid fill classes)`);
}
