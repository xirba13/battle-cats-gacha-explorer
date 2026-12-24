#!/usr/bin/env python3
"""
update_cat_guide.py
Regenerate cat_guide_master.json from the Battle Cats Wiki Cat Guide page.

Two input modes:
  1) Live fetch:   --url https://battlecats.miraheze.org/wiki/Cat_Guide
  2) Saved file:   --input Cat_Guide.html   (raw .html OR a "Save page as" .mhtml)

Miraheze blocks some automated requests (GitHub's servers, for one; a home
connection usually gets through). If the live fetch fails, open the page in your
browser, Save As (Webpage / .mhtml or .html), and pass it with --input. The
parser handles both formats.

Writes public/data/cat_guide_master.json, the site's copy, by default.

Examples:
  python scripts/update_cat_guide.py --url https://battlecats.miraheze.org/wiki/Cat_Guide \
      --game-version 16.0.1 --previous public/data/cat_guide_master.json
  python scripts/update_cat_guide.py --input Cat_Guide.mhtml --region en --output other.json
"""

import argparse
import html
import json
import os
import re
import sys
import urllib.request

DEFAULT_OUTPUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "cat_guide_master.json")

# Wiki version tab -> article id used on the page
REGION_TAB = {
    "en": "English_Version",
    "jp": "Japanese_Version",
    "kr": "Korean_Version",
    "tw": "Taiwanese_Version",
}
REGION_LABEL = {
    "en": "BCEN (English)",
    "jp": "BCJP (Japanese)",
    "kr": "BCKR (Korean)",
    "tw": "BCTW (Taiwanese)",
}
TAB_ORDER = ["English_Version", "Japanese_Version", "Korean_Version", "Taiwanese_Version"]

# Cat Guide rarity label -> the label godfat uses
RARITY_GODFAT = {"Uber Super Rare": "Uber Rare", "Legendary": "Legend Rare"}

# The live page links to "/wiki/...", a saved one to the full address
UNIT_RE = re.compile(
    r'<a href="(?:https://battlecats\.miraheze\.org)?/wiki/[^"]+"\s+title="([^"]+)">'
    r'<img[^>]*src="([^"]*?/(?:\d+px-)?(Uni[^"/]+\.png))"([^>]*)>',
    re.DOTALL,
)
# A saved page's src is a local file; srcset still has the CDN address
SRCSET_RE = re.compile(r'srcset="((?:https?:)?//[^" ]+)')
PANEL_RE = re.compile(r'id="mw-customcollapsible-(page\d+)"')
RARITY_RE = re.compile(r'class="rarity-button[^"]*"[^>]*>([^<]+)</div>')

# Stable per-unit id used as the URL bitmask key (see src/owncode.js).
# It must NEVER change for an existing unit and only grow for new ones, so it is
# derived from the in-game unit id (the UniNNN in the icon filename) — NOT the
# Cat Guide display position (global_index renumbers when a unit is inserted
# mid-guide). Ancient Eggs all share the Uni000_m00 placeholder icon, so they
# have no distinct UniNNN; their unique, stable discriminator is the code in
# their name ("Ancient Egg: N107"), mapped into a reserved high block that real
# game ids (which grow slowly) won't reach.
EGG_UID_BASE = 100_000
EGG_RE = re.compile(r"Ancient Egg:\s*N(\d+)", re.IGNORECASE)
ICON_ID_RE = re.compile(r"Uni(\d+)")


def compute_uid(name: str, icon: str):
    egg = EGG_RE.search(name)
    if egg:
        return EGG_UID_BASE + int(egg.group(1))
    m = ICON_ID_RE.search(icon or "")
    return int(m.group(1)) if m else None


def load_source(args) -> str:
    if args.input:
        # latin-1 tolerates the binary segments of an .mhtml file
        with open(args.input, "r", encoding="latin-1") as f:
            return f.read()
    req = urllib.request.Request(
        args.url,
        headers={
            "User-Agent": "cat-guide-update/1.0",
            "Accept": "text/html,application/xhtml+xml",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode("utf-8", errors="replace")
    except Exception as e:
        sys.exit(
            f"Live fetch failed ({e}).\n"
            "Miraheze likely blocked the request. Open the page in your browser, "
            "Save As (.mhtml or .html), and re-run with --input FILE."
        )


def slice_region(content: str, region: str) -> str:
    """Return only the chosen version tab's article, so other regions don't bleed in."""
    tab_id = REGION_TAB[region]
    # The wiki has used both id="English_Version" and id="tabber-English_Version"
    tabs = {m.group(1): m.start() for m in re.finditer(
        r'id="(?:tabber-)?(' + "|".join(TAB_ORDER) + r')"', content)}
    start = tabs.get(tab_id)
    if start is None:
        sys.exit(f"Could not find the '{tab_id}' section. Is this the Cat Guide page?")
    # End at the next version tab that appears after start (whichever comes first)
    later = [p for p in tabs.values() if p > start]
    end = min(later) if later else len(content)
    return content[start:end]


def parse(section: str):
    panels = list(PANEL_RE.finditer(section))
    if not panels:
        sys.exit("No Cat Guide panels found. The page structure may have changed.")
    units = []
    gidx = 0
    for i, m in enumerate(panels):
        nxt = panels[i + 1].start() if i + 1 < len(panels) else len(section)
        chunk = section[m.end():nxt]
        rar_m = RARITY_RE.search(chunk)
        rarity = html.unescape(rar_m.group(1).strip()) if rar_m else "Unknown"
        found = UNIT_RE.findall(chunk)
        if not found:
            sys.exit(f"No units found on page {i + 1} of the guide. The page structure may have changed; nothing was written.")
        for slot, (name, url, icon, rest) in enumerate(found):
            if url.startswith("//"):  # the live page
                url = "https:" + url
            elif not url.startswith("http"):
                srcset = SRCSET_RE.search(rest)
                url = re.sub(r"^//", "https://", srcset.group(1)) if srcset else ""
            name = html.unescape(name).strip()
            units.append({
                "global_index": gidx,
                "uid": compute_uid(name, icon),
                "page": i + 1,
                "slot": slot,
                "row": slot // 6,
                "col": slot % 6,
                "name": name,
                "rarity_guide": rarity,
                "rarity_godfat": RARITY_GODFAT.get(rarity, rarity),
                "icon": icon,
                "icon_url": url or None,
            })
            gidx += 1
    return units, len(panels)


def main():
    ap = argparse.ArgumentParser(description="Regenerate cat_guide_master.json from the Battle Cats Wiki.")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--url", help="Live Cat Guide URL (battlecats.miraheze.org/wiki/Cat_Guide)")
    src.add_argument("--input", help="Path to a saved .html or .mhtml of the Cat Guide page")
    ap.add_argument("--region", default="en", choices=REGION_TAB.keys(), help="Version tab to parse (default: en)")
    ap.add_argument("--game-version", help="Game version represented by this guide, e.g. 16.0.1")
    ap.add_argument("--previous", help="Existing master JSON; preserves its icon fallback URLs by stable uid")
    ap.add_argument("--output", default=DEFAULT_OUTPUT, help="Output JSON path (default: the site's copy)")
    args = ap.parse_args()

    content = load_source(args)
    section = slice_region(content, args.region)
    units, pages = parse(section)

    # uid is the URL bitmask key, so it must be unique. Catch any new icon
    # collision (the way Ancient Eggs share Uni000_m00) before it ships.
    seen: dict[int, str] = {}
    missing = [u["name"] for u in units if u["uid"] is None]
    collisions = []
    for u in units:
        uid = u["uid"]
        if uid is None:
            continue
        if uid in seen:
            collisions.append((uid, seen[uid], u["name"]))
        else:
            seen[uid] = u["name"]
    if missing:
        sys.exit(f"{len(missing)} units have no derivable uid: {missing[:10]}")
    if collisions:
        sys.exit(f"{len(collisions)} uid collisions need a disambiguation rule: {collisions[:10]}")

    previous_by_uid = {}
    if args.previous:
        with open(args.previous, "r", encoding="utf-8") as f:
            previous = json.load(f)
        for old in previous.get("units", []):
            uid = old.get("uid")
            if uid is None:
                uid = compute_uid(old.get("name", ""), old.get("icon", ""))
            if uid is not None:
                previous_by_uid[uid] = old
        # The daily job can know a unit before the wiki does: never lose one.
        gone = [old["name"] for uid, old in previous_by_uid.items() if uid not in seen]
        if gone and previous.get("_meta", {}).get("region") == REGION_LABEL[args.region]:
            sys.exit(f"The page lacks {len(gone)} units {args.previous} has: {gone[:10]}. "
                     "Nothing was written (leave out --previous to write it anyway).")
        for unit in units:
            old = previous_by_uid.get(unit["uid"])
            if old and old.get("icon_url") and (args.input or not unit["icon_url"]):
                unit["icon_url"] = old.get("icon_url")

    out = {
        "_meta": {
            "source": "battlecats.miraheze.org/wiki/Cat_Guide",
            "region": REGION_LABEL[args.region],
            "layout": "6 cols x 4 rows per page",
            "total": len(units),
            "pages": pages,
            "note": "Order mirrors in-game Cat Guide with NO filter applied. First forms (f00) only.",
        },
        "units": units,
    }
    if args.game_version:
        out["_meta"]["game_version"] = args.game_version
    with open(args.output, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)

    # Summary so you can sanity-check after each game update
    from collections import Counter
    by_rar = Counter(u["rarity_guide"] for u in units)
    print(f"Wrote {args.output}: {len(units)} units across {pages} pages ({REGION_LABEL[args.region]}).")
    print("By rarity:", dict(by_rar))
    missing = [u["name"] for u in units if not u["icon_url"]]
    if missing:
        print(f"WARNING: {len(missing)} units missing icon_url:", missing[:10])


if __name__ == "__main__":
    main()
