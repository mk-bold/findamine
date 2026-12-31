import { readFileSync } from "node:fs";
import path from "node:path";

/** Reads the hunts out of the seed SQL as hunt JSON, without a database. */

const seed = (name: string) =>
  readFileSync(path.resolve(__dirname, "../../../supabase/seed", name), "utf8").replace(/\r\n/g, "\n");

export function stGeorgeHunts(): Record<string, unknown>[] {
  return [...seed("st_george_hunts.sql").matchAll(/\$j\$([\s\S]*?)\$j\$/g)].map((m) => JSON.parse(m[1]));
}

/** Splits "a, 'b, c', ARRAY['d']" at its top-level commas. */
function splitValues(tuple: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (const ch of tuple) {
    if (ch === "'") quoted = !quoted;
    if (!quoted && (ch === "[" || ch === "(")) depth += 1;
    if (!quoted && (ch === "]" || ch === ")")) depth -= 1;
    if (!quoted && depth === 0 && ch === ",") {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  return [...parts, current.trim()];
}

function parseLiteral(sql: string): unknown {
  const text = /^'([\s\S]*)'(::jsonb)?$/.exec(sql);
  if (!text) return Number.isFinite(Number(sql)) ? Number(sql) : sql;
  const value = text[1].replace(/''/g, "'");
  return text[2] ? JSON.parse(value) : value;
}

type Row = Record<string, unknown>;

export function collegeCampusHunts(): Record<string, unknown>[] {
  const insert =
    /INSERT INTO public\.(\w+) \(([^)]+)\)\s+VALUES \(([\s\S]*?)\)(?:\s+RETURNING id INTO \w+)?;|v_primer := (NULL);/g;
  const hunts: Array<Row & { stops: Row[] }> = [];
  let latest: Record<string, Row | null> = {};
  for (const m of seed("college_campus_hunts.sql").matchAll(insert)) {
    if (m[4]) {
      latest = { ...latest, primers: null };
      continue;
    }
    const values = splitValues(m[3]);
    const row: Row = Object.fromEntries(m[2].split(",").map((column, i) => [column.trim(), parseLiteral(values[i])]));
    if (m[1] === "hunts") {
      hunts.push({
        title: row.title,
        description: row.description,
        audience: row.target_audience,
        minutes: row.estimated_duration_min,
        theme: row.theme,
        narrative: row.theme_narrative,
        stops: [],
      });
    } else if (m[1] === "finds") {
      const { locations: place, primers: primer, tasks: task } = latest;
      hunts[hunts.length - 1].stops.push({
        place: place?.name,
        lat: place?.latitude,
        lng: place?.longitude,
        radius: place?.radius_meters,
        loc_type: place?.location_type,
        clue: row.clue_text,
        hints: row.clue_hints,
        ...(primer ? { primer: { title: primer.title, ...(primer.content as Row) } } : {}),
        task_title: task?.title,
        type: task?.challenge_type,
        content: task?.content,
      });
    } else latest = { ...latest, [m[1]]: row };
  }
  return hunts;
}
