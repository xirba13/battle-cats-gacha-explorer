// The units' icons (public/icons/), for the daily Cat Guide update: a unit
// without one gets the game's own file, from godfat's site. It's the same file
// people upload to the wiki, where the other icons came from, with the same
// frame and see-through margin. The wiki turns GitHub's servers away; his site
// doesn't.
//
// An icon is never worth stopping an update for: whatever goes wrong here is a
// note for the job's page. Meanwhile the site shows the wiki's icon, or a "?",
// and the next day's run tries again.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { USER_AGENT } from "./cat-guide-data.mjs";

export const ICONS_URL = "https://bc.godfat.org/extract/en";
const MAX_ICONS = 40; // in one run
const PAUSE_MS = 300; // between two of them

// The units whose icon isn't one of `files`, one per icon (the eggs share theirs).
export function missingIcons(guide, files) {
  const have = new Set(files);
  const missing = new Map();
  for (const u of guide.units) if (!have.has(u.icon) && !missing.has(u.icon)) missing.set(u.icon, u);
  return [...missing.values()];
}

// Whether these bytes are a whole PNG, square like every icon in the guide: not
// an error page, half a file, or an icon cropped to its frame.
export function isIcon(bytes) {
  const b = Buffer.from(bytes);
  const text = (from, to) => b.toString("latin1", from, to);
  if (b.length < 57 || b.length > 200_000 || text(0, 8) !== "\x89PNG\r\n\x1a\n" || text(12, 16) !== "IHDR") return false;
  const [width, height] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  return width === height && width >= 64 && width <= 512 && text(b.length - 8, b.length - 4) === "IEND";
}

// Save these units' icons into `dir`. Returns {saved, notes}; never throws.
export async function saveIcons(units, dir, { get = fetch, pause = PAUSE_MS } = {}) {
  const saved = [];
  const notes = [];
  for (const [i, unit] of units.slice(0, MAX_ICONS).entries()) {
    const id = /^Uni(\d{3,})_f00\.png$/.exec(unit.icon)?.[1];
    if (!id) {
      notes.push(`${unit.name}'s icon (${unit.icon}) isn't one the game has.`);
      continue;
    }
    if (i > 0) await sleep(pause);
    try {
      const res = await get(`${ICONS_URL}/uni${id}_f00.png`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) {
        notes.push(`godfat's site doesn't have ${unit.name}'s icon yet.`);
        continue;
      }
      if (!res.ok) { // turned away: don't insist
        notes.push(`godfat's site answered HTTP ${res.status} for ${unit.name}'s icon, so no more were asked for.`);
        break;
      }
      const bytes = await res.arrayBuffer();
      if (!isIcon(bytes)) {
        notes.push(`What godfat's site has for ${unit.name} isn't an icon like the others.`);
        continue;
      }
      await writeFile(join(dir, unit.icon), Buffer.from(bytes));
      saved.push(unit);
    } catch (e) {
      notes.push(`Couldn't get ${unit.name}'s icon (${e.message}), so no more were asked for.`);
      break;
    }
  }
  return { saved, notes };
}
