// Copy the Cat Guide list over another copy of it, under the daily update's
// rules (cat-guide-data.mjs): nothing removed, renamed or given another id. The
// icons the other copy lacks go with it. The daily job uses this to give the
// `local` branch, whose app has its own copy, the same guide as the site.
//   node scripts/copy-cat-guide.mjs FROM.json TO.json FROM_ICONS TO_ICONS [--message commit.txt]
import { copyFile, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { checkGuide, commitMessage } from "./cat-guide-data.mjs";
import { missingIcons } from "./cat-guide-icons.mjs";

const { values: args, positionals: [from, to, fromIcons, toIcons] } = parseArgs({
  options: { message: { type: "string" } },
  allowPositionals: true,
});
if (!toIcons) throw new Error("usage: copy-cat-guide.mjs FROM.json TO.json FROM_ICONS TO_ICONS [--message FILE]");

const [text, old] = await Promise.all([from, to].map((path) => readFile(path, "utf8")));
const [guide, before] = [text, old].map((t) => JSON.parse(t));
if (text !== old) {
  checkGuide(before, guide);
  await writeFile(to, text, "utf8");
}
const available = new Set(await readdir(fromIcons));
const icons = missingIcons(guide, await readdir(toIcons)).filter((u) => available.has(u.icon));
for (const u of icons) await copyFile(join(fromIcons, u.icon), join(toIcons, u.icon));

if (text === old && !icons.length) {
  console.log("Already the same.");
} else {
  const had = new Set(before.units.map((u) => u.uid));
  const waiting = new Set(guide._meta.unplaced ?? []);
  const message = commitMessage({
    guide,
    changed: text !== old,
    added: guide.units.filter((u) => !had.has(u.uid)),
    settled: guide.units.filter((u) => (before._meta.unplaced ?? []).includes(u.uid) && !waiting.has(u.uid)),
    pending: guide.units.filter((u) => waiting.has(u.uid)),
    moved: 0,
    icons,
  });
  if (args.message) await writeFile(args.message, message, "utf8");
  console.log(`Updated ${to}:\n${message}`);
}
