from pathlib import Path

BOT_DIR = Path(__file__).resolve().parents[1]


def test_buttons_use_the_plus_app_emoji_instead_of_the_unicode_plus():
    sources = [path for path in BOT_DIR.rglob("*.py") if path.parent.name != "tests"]

    offenders = [
        f"{path.relative_to(BOT_DIR)}:{number}"
        for path in sources
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1)
        if _has_unicode_plus(line) and "ADD_BUTTON_EMOJI_FALLBACK =" not in line
    ]

    assert offenders == []


def _has_unicode_plus(line: str) -> bool:
    return "➕" in line or "\\u2795" in line
