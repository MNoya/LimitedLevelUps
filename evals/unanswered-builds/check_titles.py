import json
import re
import subprocess
import sys
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from conversations import DATA, FOLDER, Channel
from titles import NO_TITLE, load_title_labels, load_titles, question_texts, title_hash

COLOR_WORDS = {
    "w": "white", "u": "blue", "b": "black", "r": "red", "g": "green", "azorius": "", "dimir": "", "rakdos": "",
    "gruul": "", "selesnya": "", "orzhov": "", "izzet": "", "golgari": "", "boros": "", "simic": "",
}

COLOR_LETTERS = {"white": "w", "blue": "u", "black": "b", "red": "r", "green": "g"}


def main() -> None:
    channel = Channel()
    texts = question_texts(channel)
    titles = load_titles(texts, write_again="--write-again" in sys.argv)
    broken = {question_id: problems(titles[question_id], texts[question_id]) for question_id in texts}
    unnamed = sum(titles[question_id] is None for question_id in texts)
    print(f"{len(texts)} titles, {unnamed} fall back to the player's name")
    for question_id, found in broken.items():
        if found:
            print(f"  {question_id}  {titles[question_id]}: {', '.join(found)}")
    answers = {"judge": judge(texts, titles)}
    labels = load_title_labels()
    for who in ("owner", "opus"):
        answers[who] = {
            question_id: label[who].split("_")[0] for question_id, label in labels.items()
            if question_id in texts and who in label and label["title"] == title_hash(titles[question_id])
        }
    for who, given in answers.items():
        good = sum(answer == "good" for answer in given.values())
        print(f"{who:<6} {good} good of {len(given)}")
    reasons = Counter(label["owner"] for label in labels.values() if label.get("owner", "good") != "good")
    print(f"owner's reasons: {dict(reasons)}")
    for first, second in (("owner", "opus"), ("owner", "judge"), ("opus", "judge")):
        compare(first, second, answers, titles)


def problems(title: str | None, text: str) -> list[str]:
    max_chars = 55
    if title is None:
        return []
    found = []
    if len(title) > max_chars:
        found.append(f"{len(title)} characters")
    if ":" in title:
        prefix = title.split(":")[0].split()[0].lower()
        if not names_colors(prefix, text.lower()):
            found.append(f"{prefix} is not in the post")
    for word in re.findall(r"(?<=[a-z,] )[A-Z][a-z]{3,}", title):
        letter = COLOR_LETTERS.get(word.lower())
        by_letter = letter and re.search(rf"\b[wubrg]*{letter}[wubrg]*\b", text.lower())
        if word.lower().rstrip("s") not in text.lower() and not by_letter:
            found.append(f"{word} is not in the post")
    return found


def names_colors(prefix: str, text: str) -> bool:
    if prefix in text:
        return True
    if not set(prefix) <= set("wubrg"):
        return False
    return all(COLOR_WORDS[letter] in text for letter in prefix)


def judge(texts: dict[str, str], titles: dict[str, str | None]) -> dict[str, str]:
    path = DATA / "title_judge.json"
    prompt = (FOLDER / "title_judge.txt").read_text()
    saved = json.loads(path.read_text()) if path.exists() else {}
    prompt_hash = title_hash(prompt)
    keys = {question_id: f"{prompt_hash}:{question_id}:{title_hash(titles[question_id])}" for question_id in texts}
    missing = [question_id for question_id in texts if keys[question_id] not in saved]
    with ThreadPoolExecutor(8) as pool:
        replies = list(pool.map(
            lambda question_id: ask_haiku(prompt, texts[question_id], titles[question_id] or NO_TITLE), missing,
        ))
    for question_id, reply in zip(missing, replies):
        found = re.findall(r"\b(good|bad)\b", reply.lower())
        if found:
            saved[keys[question_id]] = found[-1]
    path.write_text(json.dumps(saved, indent=1))
    return {question_id: saved[key] for question_id, key in keys.items() if key in saved}


def ask_haiku(prompt: str, text: str, title: str) -> str:
    command = [
        "claude", "-p", "--model", "claude-haiku-5-5", "--effort", "low", "--system-prompt", prompt, "--tools", "",
        "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
    ]
    question = f"<post>\n{text}\n</post>\n<title>{title}</title>"
    try:
        return subprocess.run(
            command, input=question, capture_output=True, text=True, timeout=60, cwd=tempfile.gettempdir(),
        ).stdout
    except subprocess.TimeoutExpired:
        return ""


def compare(first: str, second: str, answers: dict[str, dict[str, str]], titles: dict[str, str | None]) -> None:
    both = [question_id for question_id in answers[first] if question_id in answers[second]]
    if not both:
        return
    different = [question_id for question_id in both if answers[first][question_id] != answers[second][question_id]]
    print(f"\n{first} and {second} agree on {len(both) - len(different)} of {len(both)}")
    for question_id in different:
        print(f"  {question_id}  {titles[question_id] or NO_TITLE}: {first} says {answers[first][question_id]}")


if __name__ == "__main__":
    main()
