// Keeping the Cat Guide list (public/data/cat_guide_master.json) up to date
// without the wiki it came from: Miraheze answers GitHub's servers with a
// Cloudflare challenge, so the daily job can't read its Cat Guide page. Two
// sources it can read give the same list (on v16.0.1, all 756 units exactly):
//   - godfat's bc-en.yaml (godfat-data.mjs): every unit's name and rarity;
//   - the game's own unitbuy.csv, from https://github.com/SploeCyber/BCData-Auto:
//     each unit's place in the guide.
//
// The rules, all checked before anything is written:
//   - a unit in the list is never removed, renamed or given another id;
//   - the sources must agree with each other and with the list on rarities;
//   - a new unit whose place isn't known goes at the end of its rarity, and is
//     moved once it is. Codes and links key on `uid`, so moving is harmless.
//
// No dependencies here: update-cat-guide-data.mjs (the daily update) and
// copy-cat-guide.mjs (the `local` branch's copy) share these rules. The units'
// icons are in cat-guide-icons.mjs.
import { createHash } from "node:crypto";

import { normalize } from "../src/engine/names.js";

export const GAME_DATA_URL = "https://raw.githubusercontent.com/SploeCyber/BCData-Auto/main";
export const USER_AGENT = "cat-guide-update/1.0";

// The game's rarity numbers, in the guide's order, and godfat's other names.
export const RARITIES = ["Normal", "Special", "Rare", "Super Rare", "Uber Super Rare", "Legendary"];
const RARITY_GODFAT = { "Uber Super Rare": "Uber Rare", Legendary: "Legend Rare" };
const PAGE_SIZE = 24;
const COLS = 6;

// Ancient Eggs share one icon; their id comes from their name's N-code, in a
// block real ids won't reach (see update_cat_guide.py, which has the same rule).
const EGG_UID_BASE = 100_000;
const EGG = /Ancient Egg:\s*N(\d+)/i;

// Units with an English name and a place in the game files that aren't in the
// English Cat Guide (the wiki's, on v16.0.1). If one comes out, take it off.
export const NOT_IN_GUIDE = new Map([
  [29, "Masked Cat"], [45, "Maiko Cat"], [53, "Evangelist Cat"],
  [62, "Toy Machine Cat"], [77, "Droid Cat"], [141, "God"],
]);

// More than this at once isn't a game update (the biggest so far added 9 units
// and moved none): something is wrong with a source.
export const MAX_NEW = 40;
export const MAX_MOVED = 20;

const some = (names, n = 5) => names.slice(0, n).join(", ") + (names.length > n ? ` and ${names.length - n} more` : "");
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// --- Reading the sources ----------------------------------------------------- //

// Full-width characters ("＆") to plain ones, single spaces.
export const cleanName = (name) => name
  .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  .replace(/\s+/g, " ").trim();

// Units that aren't out in English have a stand-in name ("771-1", "(765?)") or
// a Japanese one.
export const isEnglishName = (name) => /[A-Za-z]/.test(name) && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(name);

// unitbuy.csv: a row per unit, by game id. Column 13 is its rarity, column 14
// its place in the guide (-1: not in it). Throws on anything else.
export function placesOf(csv) {
  const lines = csv.replace(/^\ufeff/, "").trimEnd().split(/\r?\n/);
  return lines.map((line, id) => {
    const row = line.split(",");
    const [rarity, place] = [row[13], row[14]].map((v) => (/^-?\d+$/.test(v ?? "") ? Number(v) : NaN));
    if (!RARITIES[rarity] || Number.isNaN(place)) throw new Error(`the game's unitbuy.csv has another format (row ${id})`);
    return { rarity, place };
  });
}

const versionParts = (v) => (/^\d+\.\d+\.\d+$/.test(v ?? "") ? v.split(".").map(Number) : null);

// Whether version `a` is newer than `b` (any version is newer than none).
export function isNewer(a, b) {
  const [x, y] = [versionParts(a), versionParts(b)];
  if (!x || !y) return Boolean(x);
  const i = x.findIndex((n, j) => n !== y[j]);
  return i >= 0 && x[i] > y[i];
}

// The newest English version in BCData-Auto's metadata.json.
export function latestVersion(metadata) {
  const versions = Object.keys(metadata?.versions?.en ?? {}).filter(versionParts);
  if (!versions.length) throw new Error("no English version listed");
  return versions.reduce((best, v) => (isNewer(v, best) ? v : best));
}

// --- The list ---------------------------------------------------------------- //

// The same text update_cat_guide.py writes, so only real changes show in git.
export const dumpGuide = (guide) => JSON.stringify(guide, null, 2);

function uidOf(id, name) {
  const egg = EGG.exec(name);
  if (egg) return EGG_UID_BASE + Number(egg[1]);
  if (/ancient egg/i.test(name)) throw new Error(`"${name}" is an Ancient Egg without its N-code, so it has no safe id`);
  return id;
}

// The wiki files an image under its name's MD5, so an icon's address is known
// without asking (it gave all 756 on v16.0.1).
export function iconUrl(icon) {
  const h = createHash("md5").update(icon).digest("hex");
  return `https://static.wikitide.net/battlecatswiki/thumb/${h[0]}/${h.slice(0, 2)}/${icon}/90px-${icon}`;
}

export function unitOf(id, { name, rarity }) {
  const icon = EGG.test(name) ? "Uni000_m00.png" : `Uni${String(id).padStart(3, "0")}_f00.png`;
  const label = RARITIES[rarity];
  return {
    global_index: 0, uid: uidOf(id, name), page: 0, slot: 0, row: 0, col: 0, name,
    rarity_guide: label, rarity_godfat: RARITY_GODFAT[label] ?? label, icon, icon_url: iconUrl(icon),
  };
}

// Number the units as the guide shows them: 24 to a page, 6 to a row, every
// rarity starting its own page.
export function laidOut(units) {
  let page = 0, slot = 0, rarity = null;
  return units.map((u, i) => {
    if (u.rarity_guide !== rarity || slot === PAGE_SIZE) {
      page += 1;
      slot = 0;
      rarity = u.rarity_guide;
    }
    const at = { ...u, global_index: i, page, slot, row: Math.floor(slot / COLS), col: slot % COLS };
    slot += 1;
    return at;
  });
}

// Units by their place in the guide. One that should have a place but doesn't
// stays right after the unit it follows now.
function byPlace(units, placeOf) {
  let last = [-1, 0];
  return units
    .map((unit) => {
      const place = placeOf(unit);
      last = place === null ? [last[0], last[1] + 1] : [place, 0];
      return { unit, key: last };
    })
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1])
    .map((x) => x.unit);
}

// The fewest units to move to turn one order into another: all but the longest
// run that keeps its order.
function movedCount(before, after) {
  const at = new Map(after.map((uid, i) => [uid, i]));
  const tails = [];
  for (const i of before.map((uid) => at.get(uid))) {
    const j = tails.findIndex((t) => t >= i);
    tails[j < 0 ? tails.length : j] = i;
  }
  return before.length - tails.length;
}

// Throws unless `after` can replace `before`: every unit still there under the
// same id, name, rarity and icon, and the list well formed.
export function checkGuide(before, after) {
  const problems = [];
  const now = new Map(after.units.map((u) => [u.uid, u]));
  if (now.size !== after.units.length) problems.push("two units share an id");
  const gone = before.units.filter((u) => !now.has(u.uid));
  if (gone.length) problems.push(`it would remove ${some(gone.map((u) => u.name))}`);
  const altered = before.units.flatMap((u) => {
    const v = now.get(u.uid);
    const k = v && ["name", "rarity_guide", "rarity_godfat", "icon"].find((key) => v[key] !== u[key]);
    return k ? [`${u.name}'s ${k} from "${u[k]}" to "${v[k]}"`] : [];
  });
  if (altered.length) problems.push(`it would change ${some(altered)}`);
  const odd = after.units.filter((u) => !Number.isInteger(u.uid) || u.uid < 0 || !isEnglishName(u.name)
    || u.name.length > 80 || /[\u0000-\u001f\u007f<>]/.test(u.name) || !RARITIES.includes(u.rarity_guide)
    || (u.uid < EGG_UID_BASE && Number(/^Uni(\d+)_/.exec(u.icon)?.[1]) !== u.uid));
  if (odd.length) problems.push(`it has odd entries: ${some(odd.map((u) => JSON.stringify(u.name)))}`);
  if (JSON.stringify(laidOut(after.units)) !== JSON.stringify(after.units)) problems.push("its pages aren't numbered in order");
  if (after._meta.total !== after.units.length || after._meta.pages !== after.units.at(-1)?.page) problems.push("its totals are wrong");
  if (problems.length) throw new Error(`the new Cat Guide list isn't safe to use: ${problems.join("; ")}`);
}

// The list with the units that came out since.
//   guide: the current list; cats: Map(game id -> {name, rarity}), from godfat;
//   game: {version, rows} from unitbuy.csv, or null when it can't be had.
// Returns {guide, changed, added, settled, pending, notes}: the units added,
// the ones whose place became known, the ones still waiting for it, and
// anything worth telling whoever looks after the site. Throws when the sources
// can't be trusted.
export function updateGuide(guide, cats, game = null) {
  const notes = [];
  const known = new Map(guide.units.map((u) => [u.uid, u]));
  const waiting = new Set(guide._meta.unplaced ?? []); // no place yet, last time
  // The game file can be from an older version than godfat's data.
  const outdated = game !== null && Math.max(...cats.keys()) >= game.rows.length;

  const idOf = new Map(); // uid -> game id, for the eggs
  const disagree = [];
  const fresh = [];
  const hidden = [];
  for (const [id, cat] of [...cats].sort((a, b) => a[0] - b[0])) {
    const name = cleanName(cat.name);
    const row = game?.rows[id];
    if (!isEnglishName(name)) continue;
    const uid = uidOf(id, name);
    idOf.set(uid, id);
    const mine = known.get(uid);
    // (A row without a place is only a stub, for a unit that version doesn't have yet.)
    if (!RARITIES[cat.rarity] || (row && (mine || row.place >= 0) && row.rarity !== cat.rarity)) disagree.push(name);
    if (mine) {
      if (mine.rarity_guide !== RARITIES[cat.rarity]) disagree.push(mine.name);
      // The path finder matches godfat's names to the guide's, so a rename needs a person.
      if (normalize(mine.name) !== normalize(name)) notes.push(`godfat now calls ${mine.name} "${name}"; the guide keeps its name.`);
    } else if (NOT_IN_GUIDE.has(id)) {
      continue;
    } else if (row && row.place < 0 && !outdated) {
      hidden.push(name);
    } else {
      fresh.push(unitOf(id, { name, rarity: cat.rarity }));
    }
  }
  if (disagree.length) throw new Error(`the sources disagree on the rarity of ${some([...new Set(disagree)])}`);
  if (fresh.length > MAX_NEW) throw new Error(`${fresh.length} new units at once is too many to be a game update: ${some(fresh.map((u) => u.name))}`);
  if (hidden.length) notes.push(`Named, but not in the game's guide yet, so left out: ${some(hidden)}.`);

  const placeOf = (u) => {
    const place = game?.rows[u.uid < EGG_UID_BASE ? u.uid : idOf.get(u.uid)]?.place ?? -1;
    return place < 0 ? null : place;
  };
  const isPending = (u) => placeOf(u) === null && (!known.has(u.uid) || waiting.has(u.uid));
  const order = RARITIES.flatMap((rarity) => {
    const all = [...guide.units, ...fresh].filter((u) => u.rarity_guide === rarity);
    const settled = all.filter((u) => !isPending(u));
    return [...(game ? byPlace(settled, placeOf) : settled), ...all.filter(isPending)];
  });
  const settledBefore = guide.units.filter((u) => !waiting.has(u.uid)).map((u) => u.uid);
  const moved = movedCount(settledBefore, order.map((u) => u.uid));
  if (moved > MAX_MOVED) throw new Error(`the game file would move ${moved} units already in the guide, too many to be right`);

  const units = laidOut(order);
  const pending = units.filter(isPending);
  const settled = units.filter((u) => waiting.has(u.uid) && !isPending(u));
  const listChanged = JSON.stringify(units) !== JSON.stringify(guide.units);
  const newer = game !== null && !outdated && isNewer(game.version, guide._meta.game_version);
  const changed = listChanged || newer || settled.length > 0;
  const { unplaced: _, ...meta } = guide._meta;
  const next = {
    _meta: {
      ...meta,
      ...(listChanged ? { source: "battlecats.miraheze.org/wiki/Cat_Guide; since then, godfat's battle-cats-rolls and the game's unitbuy.csv" } : {}),
      total: units.length,
      pages: units.at(-1).page,
      ...(newer ? { game_version: game.version } : {}),
      ...(pending.length ? { unplaced: pending.map((u) => u.uid) } : {}),
    },
    units,
  };
  checkGuide(guide, next);
  return { guide: changed ? next : guide, changed, added: units.filter((u) => !known.has(u.uid)), settled, pending, moved, notes };
}

// The commit message for a changed list, and for the icons saved with it (or
// without it: `changed` false).
export function commitMessage({ guide, changed, added, settled, pending, moved, icons = [] }) {
  // With units waiting, the list is ahead of the version it was last placed for.
  const version = guide._meta.game_version && !pending.length ? ` (v${guide._meta.game_version})` : "";
  const names = (units) => units.map((u) => u.name).join(", ");
  let title = `data: mark the Cat Guide current${version}`;
  if (added.length) title = `data: add ${count(added.length, "unit")} to the Cat Guide${version}`;
  else if (settled.length || moved) title = `data: put ${count(settled.length + moved, "unit")} in place in the Cat Guide${version}`;
  else if (!changed) title = `data: save ${count(icons.length, "unit icon")}`;
  const body = [
    added.length ? `New: ${names(added)}.` : "",
    settled.length ? `Now in their place: ${names(settled)}.` : "",
    pending.length ? `At the end of their rarity until their place is known: ${names(pending)}.` : "",
    icons.length ? `Icons: ${names(icons)}.` : "",
  ].filter(Boolean);
  return `${[title, ...(body.length ? ["", ...body] : [])].join("\n")}\n`;
}
