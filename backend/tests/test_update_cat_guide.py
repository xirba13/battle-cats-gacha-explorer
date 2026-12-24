"""The Cat Guide scraper (scrapers/update_cat_guide.py): it reads the live page
and a saved one alike, and never replaces the list with a worse one."""
import importlib.util
import json
import os
import sys

import pytest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "..", "scrapers", "update_cat_guide.py")
spec = importlib.util.spec_from_file_location("update_cat_guide", SCRIPT)
scraper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scraper)

CDN = "//static.wikitide.net/battlecatswiki"
UNITS = [("Pogo Cat", "Uni037_f00.png"), ("Ancient Egg: N201", "Uni000_m00.png")]


def page(units=UNITS, saved=False):
    """The guide's markup, as the site sends it or as a browser saves it."""
    wiki = "https://battlecats.miraheze.org" if saved else ""
    tiles = "".join(
        f'<a href="{wiki}/wiki/X" title="{name}"><img alt="{name}" '
        f'src="{"./Cat Guide_files/" + icon if saved else f"{CDN}/thumb/a/ab/{icon}/90px-{icon}"}" '
        f'srcset="{CDN}/a/ab/{icon} 2x"></a>'
        for name, icon in units
    )
    return (
        '<article id="tabber-English_Version"><div id="mw-customcollapsible-page16694">'
        f'<div class="rarity-button x">Rare</div>{tiles}</div></article>'
        '<article id="tabber-Japanese_Version"></article>'
    )


@pytest.fixture
def run(tmp_path, monkeypatch):
    """Run the script on some markup; returns the units it wrote, or None."""
    def _run(markup, *args):
        source, output = tmp_path / "page.html", tmp_path / "out.json"
        source.write_text(markup, encoding="utf-8")
        output.unlink(missing_ok=True)
        monkeypatch.setattr(sys, "argv", ["x", "--input", str(source), "--output", str(output), *args])
        try:
            scraper.main()
        finally:
            _run.wrote = output.exists()
        return json.loads(output.read_text(encoding="utf-8"))["units"]
    return _run


def test_live_and_saved_pages_give_the_same_units(run):
    live, saved = run(page()), run(page(saved=True))
    assert [(u["uid"], u["name"], u["rarity_guide"]) for u in live] == [
        (37, "Pogo Cat", "Rare"), (100201, "Ancient Egg: N201", "Rare"),
    ]
    assert [{**u, "icon_url": None} for u in live] == [{**u, "icon_url": None} for u in saved]
    assert live[0]["icon_url"] == f"https:{CDN}/thumb/a/ab/Uni037_f00.png/90px-Uni037_f00.png"
    assert saved[0]["icon_url"] == f"https:{CDN}/a/ab/Uni037_f00.png"


def test_a_page_it_cannot_read_writes_nothing(run):
    with pytest.raises(SystemExit, match="No units found on page 1"):
        run(page().replace('href="/wiki/', 'href="/other/'))
    assert not run.wrote


def test_a_page_missing_a_known_unit_writes_nothing(run, tmp_path):
    previous = tmp_path / "previous.json"
    previous.write_text(json.dumps({
        "_meta": {"region": "BCEN (English)"},
        "units": [{"uid": 37, "name": "Pogo Cat"}, {"uid": 999, "name": "Newest Cat"}],
    }), encoding="utf-8")
    with pytest.raises(SystemExit, match="lacks 1 units .*Newest Cat"):
        run(page(), "--previous", str(previous))
    assert not run.wrote
    assert len(run(page())) == 2  # without --previous it's written anyway
