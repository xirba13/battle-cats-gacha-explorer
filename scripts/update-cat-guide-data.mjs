// Add the units that came out since to public/data/cat_guide_master.json, the
// Cat Guide list, from godfat's data and the game's own unitbuy.csv
// (cat-guide-data.mjs has the sources and the rules), and save the icon of any
// unit that has none in public/icons/ (cat-guide-icons.mjs).
//
// A GitHub Actions job (.github/workflows/update-data.yml) runs this every day
// and commits what changed; run it yourself to update it sooner:
//   pnpm update-guide                         # download both sources
//   pnpm update-guide --godfat bc-en.yaml --unitbuy unitbuy.csv --game-version 16.0.1
//   ... --guide other.json --icons other-dir  # update another copy
//   ... --no-icons                            # only the list
//   ... --message commit.txt                  # write a commit message when it changed
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  GAME_DATA_URL, USER_AGENT, commitMessage, dumpGuide, latestVersion, placesOf, updateGuide,
} from "./cat-guide-data.mjs";
import { missingIcons, saveIcons } from "./cat-guide-icons.mjs";
import { SOURCE_URL, allCats } from "./godfat-data.mjs";

const inPublic = (path) => fileURLToPath(new URL(`../public/${path}`, import.meta.url));
const { values: args } = parseArgs({
  options: {
    guide: { type: "string", default: inPublic("data/cat_guide_master.json") },
    icons: { type: "string", default: inPublic("icons") },
    "no-icons": { type: "boolean", default: false },
    godfat: { type: "string" },
    unitbuy: { type: "string" },
    "game-version": { type: "string" },
    message: { type: "string" },
  },
});

// On GitHub, a warning shows on the job's page.
const warn = (text) => console.log(process.env.GITHUB_ACTIONS
  ? `::warning title=Cat Guide::${text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`
  : `Note: ${text}`);

async function download(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status}`);
  return res.text();
}

// The newest English unitbuy.csv. Not getting it is fine (new units wait at the
// end of their rarity); getting one in another format isn't.
async function gameFile() {
  if (args.unitbuy) return { version: args["game-version"], rows: placesOf(await readFile(args.unitbuy, "utf8")) };
  let version, csv;
  try {
    version = latestVersion(JSON.parse(await download(`${GAME_DATA_URL}/metadata.json`)));
    csv = await download(`${GAME_DATA_URL}/game_data/en/${version}/DataLocal/unitbuy.csv`);
  } catch (e) {
    warn(`Couldn't get the game's unitbuy.csv (${e.message}): the order stays as it is, and new units go at the end of their rarity for now.`);
    return null;
  }
  return { version, rows: placesOf(csv) };
}

const guide = JSON.parse(await readFile(args.guide, "utf8"));
const [cats, game] = await Promise.all([
  (args.godfat ? readFile(args.godfat, "utf8") : download(SOURCE_URL)).then(allCats),
  gameFile(),
]);
const result = updateGuide(guide, cats, game);
if (result.changed) await writeFile(args.guide, dumpGuide(result.guide), "utf8");
const icons = args["no-icons"]
  ? { saved: [], notes: [] }
  : await saveIcons(missingIcons(result.guide, await readdir(args.icons)), args.icons);
[...result.notes, ...icons.notes].forEach(warn);
if (result.changed || icons.saved.length) {
  const message = commitMessage({ ...result, icons: icons.saved });
  if (args.message) await writeFile(args.message, message, "utf8");
  console.log(`Updated ${args.guide}:\n${message}`);
} else {
  console.log(`Nothing new: ${guide.units.length} units, v${guide._meta.game_version} (game file: ${game ? `v${game.version}` : "none"}).`);
}
