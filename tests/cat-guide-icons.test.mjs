// The icons the daily Cat Guide update saves (scripts/cat-guide-icons.mjs):
// which ones, what counts as an icon, and that no problem with them can stop an
// update.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { commitMessage, laidOut, unitOf } from "../scripts/cat-guide-data.mjs";
import { ICONS_URL, isIcon, missingIcons, saveIcons } from "../scripts/cat-guide-icons.mjs";

const ICONS = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
const PNG = readFileSync(join(ICONS, "Uni000_f00.png"));

const units = laidOut([
  [0, "Cat", 0], [656, "Ancient Egg: N001", 1], [657, "Ancient Egg: N002", 1], [886, "Eternis the Voyager", 4], [1000, "Future Cat", 4],
].map(([id, name, rarity]) => unitOf(id, { name, rarity })));
const [cat, egg, , eternis, future] = units;
const guide = { _meta: { game_version: "1.0.0" }, units };

// Run saveIcons in a throwaway folder, with `answer(url)` in place of the web.
async function save(list, answer) {
  const dir = mkdtempSync(join(tmpdir(), "icons-"));
  const asked = [];
  try {
    const get = async (url, options) => { asked.push([url, options.headers["User-Agent"]]); return answer(url); };
    const { saved, notes } = await saveIcons(list, dir, { get, pause: 0 });
    return { saved: saved.map((u) => u.name), notes, asked, files: Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f))])) };
  } finally {
    rmSync(dir, { recursive: true });
  }
}
const ok = (body = PNG) => new Response(body);
const status = (code) => new Response("<html>Just a moment...</html>", { status: code });

test("only units without an icon are looked for, and the eggs' shared one once", () => {
  assert.deepEqual(missingIcons(guide, ["Uni000_f00.png", "Uni000_m00.png", "Uni886_f00.png"]), [future]);
  assert.deepEqual(missingIcons(guide, []), [cat, egg, eternis, future]);
  assert.deepEqual(missingIcons(guide, units.map((u) => u.icon)), []);
});

test("every saved icon is a whole, square PNG", () => {
  const files = readdirSync(ICONS);
  assert.ok(files.length > 700);
  assert.deepEqual(files.filter((f) => !isIcon(readFileSync(join(ICONS, f)))), []);
});

test("anything else isn't an icon", () => {
  const sized = (width, height) => { const b = Buffer.from(PNG); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); return b; };
  assert.ok(isIcon(sized(128, 128)));
  const bad = {
    "an error page": Buffer.from("<!DOCTYPE html><title>Just a moment...</title>".padEnd(500)),
    "nothing": Buffer.alloc(0),
    "half a file": PNG.subarray(0, PNG.length / 2),
    "cropped to its frame": sized(104, 79),
    "one pixel": sized(1, 1),
    "a poster": sized(2000, 2000),
    "far too big a file": Buffer.concat([PNG.subarray(0, -12), Buffer.alloc(200_000), PNG.subarray(-12)]),
  };
  for (const [what, bytes] of Object.entries(bad)) assert.equal(isIcon(bytes), false, what);
});

test("a missing icon is saved as it comes, from godfat's site", async () => {
  const r = await save([eternis, future], () => ok());
  assert.deepEqual(r.saved, ["Eternis the Voyager", "Future Cat"]);
  assert.deepEqual(r.asked, [[`${ICONS_URL}/uni886_f00.png`, "cat-guide-update/1.0"], [`${ICONS_URL}/uni1000_f00.png`, "cat-guide-update/1.0"]]);
  assert.deepEqual(Object.keys(r.files).sort(), ["Uni1000_f00.png", "Uni886_f00.png"]);
  assert.ok(r.files["Uni886_f00.png"].equals(PNG));
  assert.deepEqual(r.notes, []);
});

test("an icon that isn't there yet, or isn't one, is skipped", async () => {
  const absent = await save([eternis, future], (url) => (url.includes("886") ? status(404) : ok()));
  assert.deepEqual([absent.saved, absent.notes], [["Future Cat"], ["godfat's site doesn't have Eternis the Voyager's icon yet."]]);
  const wrong = await save([eternis, future], (url) => (url.includes("886") ? ok("<html>") : ok()));
  assert.deepEqual([wrong.saved, Object.keys(wrong.files)], [["Future Cat"], ["Uni1000_f00.png"]]);
  assert.match(wrong.notes[0], /for Eternis the Voyager isn't an icon/);
  const eggs = await save([egg], () => ok()); // the game has no icon for an egg
  assert.deepEqual([eggs.saved, eggs.asked, eggs.notes.length], [[], [], 1]);
});

test("being turned away or offline ends it quietly, without insisting", async () => {
  for (const code of [403, 429, 503]) {
    const r = await save([eternis, future], () => status(code));
    assert.deepEqual([r.saved, r.files, r.asked.length], [[], {}, 1]);
    assert.match(r.notes[0], new RegExp(`answered HTTP ${code} for Eternis the Voyager's icon`));
  }
  const offline = await save([eternis, future], () => { throw new Error("fetch failed"); });
  assert.deepEqual([offline.saved, offline.asked.length, offline.notes], [[], 1, ["Couldn't get Eternis the Voyager's icon (fetch failed), so no more were asked for."]]);
});

test("one run asks for 40 icons at most", async () => {
  const many = Array.from({ length: 50 }, (_, i) => unitOf(200 + i, { name: `Cat ${i}`, rarity: 4 }));
  const r = await save(many, () => ok());
  assert.deepEqual([r.saved.length, r.asked.length], [40, 40]);
});

test("the commit says which icons came", () => {
  const none = { guide, added: [], settled: [], pending: [], moved: 0 };
  assert.equal(commitMessage({ ...none, changed: false, icons: [eternis] }), "data: save 1 unit icon\n\nIcons: Eternis the Voyager.\n");
  assert.equal(commitMessage({ ...none, changed: true, added: [eternis, future], icons: [eternis] }),
    "data: add 2 units to the Cat Guide (v1.0.0)\n\nNew: Eternis the Voyager, Future Cat.\nIcons: Eternis the Voyager.\n");
});
