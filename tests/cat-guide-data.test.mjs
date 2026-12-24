// The daily Cat Guide update (scripts/cat-guide-data.mjs): which units it adds,
// where, and everything it must refuse to do to a list people's codes, links and
// wishlists point into.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MAX_NEW, checkGuide, cleanName, commitMessage, dumpGuide, isEnglishName, isNewer, laidOut, latestVersion,
  placesOf, unitOf, updateGuide,
} from "../scripts/cat-guide-data.mjs";
import { allCats } from "../scripts/godfat-data.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts) => readFileSync(join(here, ...parts), "utf8");

// A guide of [game id, name, rarity] units, in that order.
function guideOf(list, meta = {}) {
  const units = laidOut(list.map(([id, name, rarity]) => unitOf(id, { name, rarity })));
  return { _meta: { source: "test", total: units.length, pages: units.at(-1).page, game_version: "1.0.0", ...meta }, units };
}
const catsOf = (list) => new Map(list.map(([id, name, rarity]) => [id, { name, rarity }]));
const gameOf = (rows, version = "1.1.0") => ({ version, rows: rows.map(([rarity, place]) => ({ rarity, place })) });
const names = (units) => units.map((u) => u.name);

// Three Rares and an Uber: ids 0-3; id 4 is the next unit to come out.
const OLD = [[0, "Pogo Cat", 2], [2, "Salon Cat", 2], [1, "Wheel Cat", 2], [3, "Ice Cat", 4]];
const ROWS = [[2, 0], [2, 20], [2, 10], [4, 0]]; // their rarities and places, by id

// --- The real thing ------------------------------------------------------------- //

test("the site's Cat Guide file is in the updater's format", () => {
  const text = read("..", "public", "data", "cat_guide_master.json");
  const guide = JSON.parse(text);
  assert.equal(dumpGuide(guide), text);
  checkGuide(guide, guide);
});

test("v15.6.1's guide becomes v16.0.1's, the same as the wiki's, unit by unit", () => {
  const real = JSON.parse(read("fixtures", "cat_guide_v16.json"));
  const cats = catsOf(real.cats);
  const game = { version: real.version, rows: real.places.map(([rarity, place]) => ({ rarity, place })) };
  const unitByUid = new Map(real.cats.filter(([, name]) => isEnglishName(name)).map(([id, name, rarity]) => {
    const u = unitOf(id, { name: cleanName(name), rarity });
    return [u.uid, u];
  }));
  const added = new Set(real.added);
  const guideWith = (uids, version) => {
    const units = laidOut(uids.map((uid) => unitByUid.get(uid)));
    return { _meta: { total: units.length, pages: units.at(-1).page, game_version: version }, units };
  };
  const before = guideWith(real.guide.filter((uid) => !added.has(uid)), "15.6.1");
  assert.equal(before.units.length, 748);

  const result = updateGuide(before, cats, game);
  assert.deepEqual(result.guide.units, guideWith(real.guide, "16.0.1").units);
  assert.equal(result.guide.units.length, 756);
  assert.deepEqual(names(result.added), ["Barista Cat", "Squad Leader Cat", "PAC-MAN", "Blinky Cat", "Inky Cat",
    "Hare of Inaba", "Ryuichi", "Eternis the Voyager"]);
  assert.equal(result.guide._meta.game_version, "16.0.1");
  assert.deepEqual([result.moved, result.pending, result.notes], [0, [], []]);

  // Run again the next day: nothing to do.
  assert.equal(updateGuide(result.guide, cats, game).changed, false);

  // Without the game file the same units come out, at the end of their rarity;
  // when it's back, they go where they belong.
  const blind = updateGuide(before, cats, null);
  assert.deepEqual(names(blind.pending).sort(), names(result.added).sort());
  assert.equal(blind.guide.units.filter((u) => u.rarity_guide === "Special").at(-1).name, "Inky Cat");
  assert.deepEqual(updateGuide(blind.guide, cats, game).guide.units, result.guide.units);
});

// --- Adding units --------------------------------------------------------------- //

test("a new unit goes in its place, and the others stay as they are", () => {
  const guide = guideOf(OLD);
  const result = updateGuide(guide, catsOf([...OLD, [4, "Bath Cat", 2]]), gameOf([...ROWS, [2, 15]]));
  assert.deepEqual(names(result.guide.units), ["Pogo Cat", "Salon Cat", "Bath Cat", "Wheel Cat", "Ice Cat"]);
  assert.deepEqual(result.guide.units[2], {
    global_index: 2, uid: 4, page: 1, slot: 2, row: 0, col: 2, name: "Bath Cat", rarity_guide: "Rare",
    rarity_godfat: "Rare", icon: "Uni004_f00.png",
    icon_url: "https://static.wikitide.net/battlecatswiki/thumb/a/a8/Uni004_f00.png/90px-Uni004_f00.png",
  });
  assert.deepEqual([result.guide.units[4].page, result.guide.units[4].slot], [2, 0]); // a rarity starts its own page
  assert.deepEqual([result.guide._meta.total, result.guide._meta.pages, result.guide._meta.game_version], [5, 2, "1.1.0"]);
  assert.equal(commitMessage(result), "data: add 1 unit to the Cat Guide (v1.1.0)\n\nNew: Bath Cat.\n");
  assert.equal(guide.units.length, 4); // the list it was given is untouched
});

test("a page holds 24 units", () => {
  const rares = Array.from({ length: 25 }, (_, i) => [i, `Cat ${i}`, 2]);
  const { units } = guideOf(rares);
  assert.deepEqual([units[23].page, units[23].slot, units[23].row, units[23].col], [1, 23, 3, 5]);
  assert.deepEqual([units[24].page, units[24].slot], [2, 0]);
});

test("a unit whose place isn't known waits at the end of its rarity", () => {
  const cats = catsOf([...OLD, [4, "Bath Cat", 2]]);
  const waiting = updateGuide(guideOf(OLD), cats, null);
  assert.deepEqual(names(waiting.guide.units), ["Pogo Cat", "Salon Cat", "Wheel Cat", "Bath Cat", "Ice Cat"]);
  assert.deepEqual(waiting.guide._meta.unplaced, [4]);
  assert.equal(waiting.guide._meta.game_version, "1.0.0");
  assert.equal(commitMessage(waiting), "data: add 1 unit to the Cat Guide\n\nNew: Bath Cat.\n"
    + "At the end of their rarity until their place is known: Bath Cat.\n");
  assert.equal(updateGuide(waiting.guide, cats, null).changed, false);

  // A game file from before the unit came out doesn't know it either.
  assert.equal(updateGuide(waiting.guide, cats, gameOf(ROWS)).changed, false);

  const placed = updateGuide(waiting.guide, cats, gameOf([...ROWS, [2, 15]]));
  assert.deepEqual(names(placed.guide.units), ["Pogo Cat", "Salon Cat", "Bath Cat", "Wheel Cat", "Ice Cat"]);
  assert.ok(!("unplaced" in placed.guide._meta));
  assert.equal(commitMessage(placed), "data: put 1 unit in place in the Cat Guide (v1.1.0)\n\nNow in their place: Bath Cat.\n");
});

test("units that aren't in the English guide are left out", () => {
  const extra = [[4, "771-1", 4], [5, "730_1", 1], [6, "(765?)", 4], [7, "ネコチーター", 4], [8, "", 1], [29, "Masked Cat", 1], [30, "C.C.", 4]];
  const rows = [...ROWS, ...Array.from({ length: 27 }, () => [1, 50])];
  for (const [id, , rarity] of extra) rows[id] = [rarity, 50];
  const result = updateGuide(guideOf(OLD), catsOf([...OLD, ...extra]), gameOf(rows));
  assert.deepEqual(names(result.added), ["C.C."]);
});

test("a unit the game doesn't put in its guide yet is left out, unless its file is out of date", () => {
  const cats = [...OLD, [4, "Bath Cat", 2]];
  const early = updateGuide(guideOf(OLD), catsOf(cats), gameOf([...ROWS, [2, -1]]));
  assert.deepEqual([early.added, early.notes], [[], ["Named, but not in the game's guide yet, so left out: Bath Cat."]]);
  // godfat knows a unit the file has no row for: the file is older, so it can't say.
  const late = updateGuide(guideOf(OLD), catsOf([...cats, [5, "Kotatsu Cat", 2]]), gameOf([...ROWS, [2, -1]]));
  assert.deepEqual(names(late.pending), ["Bath Cat", "Kotatsu Cat"]);
  assert.equal(late.guide._meta.game_version, "1.0.0"); // the list is ahead of that file
});

test("an Ancient Egg gets its id from its N-code", () => {
  const result = updateGuide(guideOf(OLD), catsOf([...OLD, [4, "Ancient Egg: N201", 2]]), gameOf([...ROWS, [2, 5]]));
  assert.deepEqual([result.added[0].uid, result.added[0].icon, result.added[0].global_index], [100201, "Uni000_m00.png", 1]);
  assert.throws(() => updateGuide(guideOf(OLD), catsOf([...OLD, [4, "Ancient Egg", 2]])), /without its N-code/);
});

test("names are tidied, and only real letters make one", () => {
  assert.equal(cleanName(" Takuya ＆  Yuki "), "Takuya & Yuki");
  assert.ok(isEnglishName("Mr.") && isEnglishName("C.C."));
  assert.ok(!isEnglishName("730_1") && !isEnglishName("(765?)") && !isEnglishName("ネコ Cat"));
});

test("a new game version is noted, an older one isn't", () => {
  const noted = updateGuide(guideOf(OLD), catsOf(OLD), gameOf(ROWS));
  assert.deepEqual([noted.changed, noted.guide._meta.game_version], [true, "1.1.0"]);
  assert.equal(commitMessage(noted), "data: mark the Cat Guide current (v1.1.0)\n");
  assert.equal(updateGuide(guideOf(OLD), catsOf(OLD), gameOf(ROWS, "0.9.0")).changed, false);
});

// --- What it refuses -------------------------------------------------------------- //

test("nothing is written when the sources disagree", () => {
  const cats = catsOf(OLD);
  assert.throws(() => updateGuide(guideOf(OLD), cats, gameOf([[2, 0], [2, 20], [3, 10], [4, 0]])), /disagree on the rarity of Salon Cat/);
  const wrong = OLD.map(([id, name, rarity]) => [id, name, name === "Ice Cat" ? 3 : rarity]);
  assert.throws(() => updateGuide(guideOf(OLD), catsOf(wrong)), /disagree on the rarity of Ice Cat/);
  const withNew = catsOf([...OLD, [4, "Bath Cat", 2]]);
  assert.throws(() => updateGuide(guideOf(OLD), withNew, gameOf([...ROWS, [4, 15]])), /disagree on the rarity of Bath Cat/);
  assert.throws(() => updateGuide(guideOf(OLD), catsOf([...OLD, [4, "Bath Cat", 9]])), /disagree on the rarity of Bath Cat/);
  // A unit that isn't out yet can have anything in its row.
  assert.deepEqual(updateGuide(guideOf(OLD), withNew, gameOf([...ROWS, [0, -1]])).added, []);
  assert.deepEqual(updateGuide(guideOf(OLD), catsOf([...OLD, [4, "5-1", 2]]), gameOf([...ROWS, [0, 15]])).added, []);
});

test("a unit is never removed or renamed, whatever the sources say", () => {
  const cats = catsOf([[0, "Pogo Cat", 2], [1, "Hermit Wheel", 2], [3, "Ice Cat", 4]]); // no Salon Cat, another name for Wheel Cat
  const result = updateGuide(guideOf(OLD), cats, gameOf(ROWS, "1.0.0"));
  assert.equal(result.changed, false);
  assert.deepEqual(names(result.guide.units), ["Pogo Cat", "Salon Cat", "Wheel Cat", "Ice Cat"]);
  assert.deepEqual(result.notes, ['godfat now calls Wheel Cat "Hermit Wheel"; the guide keeps its name.']);
});

test("too many new units, or a scrambled order, stop it", () => {
  const many = Array.from({ length: MAX_NEW + 1 }, (_, i) => [200 + i, `New Cat ${i}`, 4]);
  assert.throws(() => updateGuide(guideOf(OLD), catsOf([...OLD, ...many])), /41 new units at once/);
  const rares = Array.from({ length: 60 }, (_, i) => [i, `Cat ${i}`, 2]);
  const places = (f) => gameOf(rares.map((_, i) => [2, f(i)]), "1.0.0");
  assert.equal(updateGuide(guideOf(rares), catsOf(rares), places((i) => i * 10)).changed, false);
  assert.throws(() => updateGuide(guideOf(rares), catsOf(rares), places((i) => 600 - i * 10)), /would move 59 units/);
  const swapped = updateGuide(guideOf(rares), catsOf(rares), places((i) => (i === 0 ? 15 : i * 10))); // one small move is fine
  assert.deepEqual([swapped.moved, names(swapped.guide.units).slice(0, 2)], [1, ["Cat 1", "Cat 0"]]);
});

test("a game file in another format is refused", () => {
  const row = (rarity, place) => [...Array(13).fill(0), rarity, place, 0].join(",");
  assert.deepEqual(placesOf(`\ufeff${row(2, 10)}\r\n${row(4, -1)}\r\n`), [{ rarity: 2, place: 10 }, { rarity: 4, place: -1 }]);
  for (const bad of ["<html>Not found</html>", row(9, 10), row(2, "x"), "1,2,3", `${row(2, 10)}\n\n${row(2, 20)}`, ""]) {
    assert.throws(() => placesOf(bad), /another format/, JSON.stringify(bad));
  }
});

test("the last check catches any unsafe list", () => {
  const before = guideOf(OLD);
  const change = (fn) => { const g = structuredClone(before); fn(g); return () => checkGuide(before, g); };
  checkGuide(before, structuredClone(before));
  assert.throws(() => checkGuide(before, guideOf(OLD.slice(1))), /would remove Pogo Cat/);
  assert.throws(change((g) => { g.units[0].name = "Other Cat"; }), /would change Pogo Cat's name from "Pogo Cat" to "Other Cat"/);
  assert.throws(change((g) => { g.units[0].rarity_guide = "Normal"; }), /would change Pogo Cat's rarity_guide from "Rare" to "Normal"/);
  assert.throws(change((g) => { g.units[1].uid = 0; g.units[1].icon = "Uni000_f00.png"; }), /share an id/);
  assert.throws(change((g) => { g.units[3].slot = 5; }), /pages aren't numbered/);
  assert.throws(change((g) => { g._meta.total = 9; }), /totals are wrong/);
  for (const name of ["<b>Cat</b>", "Cat\n::warning::x", "x".repeat(81), "123"]) {
    assert.throws(() => checkGuide(before, guideOf([...OLD, [4, name, 4]])), /odd entries/, JSON.stringify(name));
  }
  assert.throws(() => updateGuide(before, catsOf([...OLD, [4, "<script>", 4]])), /odd entries/);
});

// --- Reading the sources ------------------------------------------------------------ //

test("the newest English version is picked by number, and only real ones", () => {
  const en = { "15.9.1": "a", "15.10.0": "b", "9.99.99": "c", "../../evil": "d", "99.0": "e" };
  assert.equal(latestVersion({ versions: { en, jp: { "16.1.1": "f" } } }), "15.10.0");
  assert.throws(() => latestVersion({ versions: { en: {} } }), /no English version/);
  assert.throws(() => latestVersion(null), /no English version/);
  assert.ok(isNewer("16.0.1", "16.0.0") && !isNewer("16.0.0", "16.0.0") && !isNewer("15.10.0", "16.0.0"));
  assert.ok(isNewer("16.0.0", undefined) && !isNewer(undefined, "16.0.0"));
});

test("godfat's cats are read whatever way their names are laid out", () => {
  const cats = allCats(`\
cats:
  1:
    name: [Cat, Macho Cat]
    desc: ["name: [Not, This]"]
    rarity: 0
  38:
    name: ["Li'l Cat: Red",
      Second Form]
    rarity: 2
  39:
    name:
    - Wheel Cat
    - Other
    rarity: 2
  40:
    desc: [No name]
    rarity: 4
gacha:
  100:
    cats: [38]
`);
  assert.deepEqual([...cats], [
    [0, { name: "Cat", rarity: 0 }], [37, { name: "Li'l Cat: Red", rarity: 2 }],
    [38, { name: "Wheel Cat", rarity: 2 }], [39, { name: "", rarity: 4 }],
  ]);
  assert.throws(() => allCats("gacha:\n  1:\n    cats: [1]\n"), /no 'cats' section/);
  assert.throws(() => allCats("cats:\n  1:\n    name: [Cat]\n"), /no id or rarity/);
});
