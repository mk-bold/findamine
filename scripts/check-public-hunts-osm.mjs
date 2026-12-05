#!/usr/bin/env node
/**
 * One-time OpenStreetMap safety scan over every approved public hunt's stops.
 *
 * Usage:
 *   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/check-public-hunts-osm.mjs
 *
 * Read-only: queries approved published hunts and prints any stops that hit
 * rail/highway blocks or water/school/home warnings without a safety note.
 */
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildQuery(lat, lng) {
  const c = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return [
    "[out:json][timeout:6];",
    "(",
    `  way["railway"~"^(rail|light_rail|subway|tram|narrow_gauge|monorail|preserved)$"](around:20,${c});`,
    `  way["highway"~"^(motorway|motorway_link|trunk|trunk_link)$"](around:25,${c});`,
    `  nwr["natural"="water"](around:35,${c});`,
    `  way["waterway"~"^(river|canal|stream|drain|ditch)$"](around:35,${c});`,
    `  nwr["landuse"~"^(reservoir|basin)$"](around:35,${c});`,
    `  nwr["amenity"~"^(school|kindergarten)$"](around:25,${c});`,
    `  nwr["landuse"="education"](around:25,${c});`,
    `  nwr["building"~"^(house|residential|detached|apartments|terrace|semidetached_house|bungalow)$"](around:40,${c});`,
    ");",
    "out tags center;",
  ].join("\n");
}

function classify(elements) {
  const blocks = new Set();
  const warnings = new Set();
  for (const el of elements) {
    const t = el.tags || {};
    if (/^(rail|light_rail|subway|tram|narrow_gauge|monorail|preserved)$/.test(t.railway || "")) blocks.add("rail_line");
    if (/^(motorway|motorway_link|trunk|trunk_link)$/.test(t.highway || "")) blocks.add("highway");
    if (
      t.natural === "water" ||
      /^(river|canal|stream|drain|ditch)$/.test(t.waterway || "") ||
      /^(reservoir|basin)$/.test(t.landuse || "")
    ) {
      warnings.add("near_water");
    }
    if (/^(school|kindergarten)$/.test(t.amenity || "") || t.landuse === "education") warnings.add("school_grounds");
    if (/^(house|residential|detached|apartments|terrace|semidetached_house|bungalow)$/.test(t.building || "")) {
      warnings.add("near_homes");
    }
  }
  return { blocks: [...blocks], warnings: [...warnings] };
}

async function main() {
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const { data: hunts, error } = await supabase
    .from("hunts")
    .select("id, title, finds(id, sort_order, deleted_at, locations(id, name, latitude, longitude, safety_notes))")
    .eq("status", "published")
    .eq("review_status", "approved")
    .is("deleted_at", null);

  if (error) {
    console.error("Failed to load hunts:", error.message);
    process.exit(1);
  }

  const findings = [];
  for (const hunt of hunts || []) {
    const stops = (hunt.finds || []).filter((f) => !f.deleted_at).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    for (let i = 0; i < stops.length; i++) {
      const loc = Array.isArray(stops[i].locations) ? stops[i].locations[0] : stops[i].locations;
      if (!loc || typeof loc.latitude !== "number" || typeof loc.longitude !== "number") continue;

      const res = await fetch(OVERPASS_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "FindamineSafetyScan/1.0" },
        body: new URLSearchParams({ data: buildQuery(loc.latitude, loc.longitude) }).toString(),
      });
      if (!res.ok) {
        console.warn(`Overpass HTTP ${res.status} for ${hunt.title} stop ${i + 1}`);
        await sleep(1500);
        continue;
      }
      const json = await res.json();
      const { blocks, warnings } = classify(json.elements || []);
      const hasNote = typeof loc.safety_notes === "string" && loc.safety_notes.trim().length > 0;
      if (blocks.length > 0 || (warnings.length > 0 && !hasNote)) {
        findings.push({
          hunt_id: hunt.id,
          hunt_title: hunt.title,
          stop_number: i + 1,
          find_id: stops[i].id,
          location_name: loc.name,
          blocks,
          warnings,
          has_safety_note: hasNote,
        });
      }
      await sleep(1100);
    }
  }

  console.log(JSON.stringify({ scanned_hunts: (hunts || []).length, flagged_stops: findings.length, findings }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
