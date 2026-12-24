import React, { useMemo, useState } from "react";
import { gachaUnits } from "../engine/data.js";
import { normalize } from "../engine/names.js";

const RES_FIELDS = [
  { key: "rare_tickets", label: "Rare Tickets", img: "rare_ticket.png" },
  { key: "cat_food", label: "Cat Food", img: "cat_food.png" },
  { key: "platinum_tickets", label: "Platinum Tickets", img: "platinum_ticket.png" },
  { key: "legend_tickets", label: "Legend Tickets", img: "legend_ticket.png" },
];

export default function TopBar({
  region, seed, setSeed, resources, setResources, lastCat, setLastCat, units, pullable, ownedCount, disclaimer,
}) {
  const [showDisclaimer, setShowDisclaimer] = useState(true);

  return (
    <header className="topbar">
      <div className="topbar-row">
        <h1>🐾 Battle Cats Gacha Explorer</h1>
        <div className="region">
          <label>Region</label>
          <span className="region-name">{region}</span>
        </div>
        <div className="owned-count">Owned: <b>{ownedCount}</b></div>
      </div>

      <div className="topbar-row">
        <div className="seed">
          <label>Current Seed</label>
          <input
            value={seed}
            placeholder="enter your seed"
            onChange={(e) => setSeed(e.target.value.trim())}
          />
        </div>
        <LastCat lastCat={lastCat} setLastCat={setLastCat} units={units} pullable={pullable} />
        <div className="resources">
          {RES_FIELDS.map((f) => (
            <label key={f.key} title={f.label}>
              <img className="res-icon" src={`/top_icons/${f.img}`} alt={f.label} />
              <input
                type="number"
                min="0"
                value={resources[f.key]}
                onChange={(e) =>
                  setResources({ ...resources, [f.key]: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </label>
          ))}
        </div>
      </div>

      {showDisclaimer && disclaimer && (
        <div className="disclaimer" onClick={() => setShowDisclaimer(false)}>
          ⚠️ <b>Experimental.</b> {disclaimer} <i>(click to hide)</i>
        </div>
      )}
    </header>
  );
}

// Beside a name in the list, its rarity. Firefox shows only this label, so
// there it needs the name too.
const FIREFOX = /Firefox\//.test(globalThis.navigator?.userAgent ?? "");
const optionLabel = (u) => (FIREFOX ? `${u.name} · ${u.rarity_guide}` : u.rarity_guide);

// The cat you pulled just before this seed. Only a Rare matters: if your next
// cat is the same Rare, the game rerolls it and you switch track. The list has
// every cat the gachas can give, so you can pick whatever you pulled; any other
// cat than a Rare gets a note that it changes nothing. Filled in when you follow
// a path; type a name to set it, or clear it.
function LastCat({ lastCat, setLastCat, units, pullable }) {
  // While you type: your text (a known name sets the cat, anything else means
  // none). Otherwise the name of the cat that's set.
  const [draft, setDraft] = useState(null);
  const byName = useMemo(() => new Map((units || []).map((u) => [normalize(u.name), u.uid])), [units]);
  const choices = useMemo(() => gachaUnits(units || [], pullable), [units, pullable]);
  const unit = lastCat === null ? null : units?.find((u) => u.uid === lastCat);
  const name = lastCat === null ? "" : unit?.name ?? `#${lastCat}`;
  const change = (value) => {
    setDraft(value);
    setLastCat(byName.get(normalize(value)) ?? null);
  };
  const unknown = draft !== null && draft.trim() !== "" && !byName.has(normalize(draft));
  return (
    <div className="last-cat"
      title="The cat you pulled just before this seed: if your next cat is the same Rare, the game rerolls it and you switch track. It's filled in when you follow a path.">
      <label htmlFor="last-cat">Last cat</label>
      <input id="last-cat" list="gacha-cats" value={draft ?? name} placeholder="none" className={unknown ? "unknown" : ""}
        onChange={(e) => change(e.target.value)} onBlur={() => setDraft(null)} />
      {lastCat !== null && (
        <button className="small clear" onClick={() => setLastCat(null)} title="No last cat" aria-label="Clear the last cat">✕</button>
      )}
      {unit && unit.rarity_godfat !== "Rare" && (
        <span className="last-note" title="The game only rerolls a repeated Rare. After any other cat, your next pulls are the same as with no last cat.">
          not a Rare: changes nothing
        </span>
      )}
      <datalist id="gacha-cats">
        {choices.map((u) => <option key={u.uid} value={u.name} label={optionLabel(u)} />)}
      </datalist>
    </div>
  );
}
