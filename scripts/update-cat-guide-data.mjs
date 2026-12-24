// Add the units that came out since to public/data/cat_guide_master.json, the
// Cat Guide list, from godfat's data and the game's own unitbuy.csv
// (cat-guide-data.mjs has the sources and the rules).
//
// A GitHub Actions job (.github/workflows/update-data.yml) runs this every day
// and commits the file when it changed; run it yourself to update it sooner:
//   pnpm update-guide                         # download both sources
//   pnpm update-guide --godfat bc-en.yaml --unitbuy unitbuy.csv --game-version 16.0.1
//   ... --guide other.json                    # update another copy
//   ... --message commit.txt                  # write a commit message when it changed
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  GAME_DATA_URL, USER_AGENT, commitMessage, dumpGuide, latestVersion, placesOf, updateGuide,
} from "./cat-guide-data.mjs";
import { SOURCE_URL, allCats } from "./godfat-data.mjs";

const { values: args } = parseArgs({
  options: {
    guide: { type: "string", default: fileURLToPath(new URL("../public/data/cat_guide_master.json", import.meta.url)) },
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
result.notes.forEach(warn);
if (result.changed) {
  await writeFile(args.guide, dumpGuide(result.guide), "utf8");
  if (args.message) await writeFile(args.message, commitMessage(result), "utf8");
  console.log(`Wrote ${args.guide}:\n${commitMessage(result)}`);
} else {
  console.log(`Nothing new: ${guide.units.length} units, v${guide._meta.game_version} (game file: ${game ? `v${game.version}` : "none"}).`);
}
