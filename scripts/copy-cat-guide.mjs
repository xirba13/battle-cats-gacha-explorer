// Copy the Cat Guide list over another copy of it, under the daily update's
// rules (cat-guide-data.mjs): nothing removed, renamed or given another id. The
// daily job uses it to give the `local` branch, whose app has its own copy, the
// same list as the site.
//   node scripts/copy-cat-guide.mjs FROM.json TO.json [--message commit.txt]
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { checkGuide, commitMessage } from "./cat-guide-data.mjs";

const { values: args, positionals: [from, to] } = parseArgs({
  options: { message: { type: "string" } },
  allowPositionals: true,
});
if (!from || !to) throw new Error("usage: copy-cat-guide.mjs FROM.json TO.json [--message FILE]");

const [text, old] = await Promise.all([from, to].map((path) => readFile(path, "utf8")));
if (text === old) {
  console.log("Already the same.");
} else {
  const [guide, before] = [text, old].map((t) => JSON.parse(t));
  checkGuide(before, guide);
  await writeFile(to, text, "utf8");
  const had = new Set(before.units.map((u) => u.uid));
  const waiting = new Set(guide._meta.unplaced ?? []);
  const message = commitMessage({
    guide,
    added: guide.units.filter((u) => !had.has(u.uid)),
    settled: guide.units.filter((u) => (before._meta.unplaced ?? []).includes(u.uid) && !waiting.has(u.uid)),
    pending: guide.units.filter((u) => waiting.has(u.uid)),
    moved: 0,
  });
  if (args.message) await writeFile(args.message, message, "utf8");
  console.log(`Wrote ${to}:\n${message}`);
}
