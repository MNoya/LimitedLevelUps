import ast
import json
import re
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from conversations import DATA, Channel, load_labels, question_text

LOG_FILE = DATA / "trial_log.json"
REPORT_FILE = DATA / "trial_report.md"
FAILURE = re.compile(r"build-nudge: (title|format) failed, (.+)$")
LOG_LINE = re.compile(r"build-nudge: (would nudge|helped|asks nothing) (https://\S+/(\d+)) format=(\w+) title=(.+)$")


def main() -> None:
    DATA.mkdir(exist_ok=True)
    saved = json.loads(LOG_FILE.read_text()) if LOG_FILE.exists() else {"decisions": {}, "failures": {}}
    decisions, failures = saved["decisions"], saved["failures"]
    if "--no-collect" not in sys.argv:
        before = len(decisions)
        for log in collect():
            decisions.update(parse(log))
            failures.update(parse_failures(log))
        LOG_FILE.write_text(json.dumps(saved, indent=1))
        print(f"{len(decisions) - before} new decisions, {len(decisions)} in total")
    if decisions:
        REPORT_FILE.write_text(report(decisions, failures))
        print(f"report in {REPORT_FILE}")


def collect() -> list[str]:
    deployments = json.loads(railway("deployment", "list", "--limit", "60", "--json"))
    ran = [deployment["id"] for deployment in deployments if deployment["status"] in ("SUCCESS", "REMOVED")]
    with ThreadPoolExecutor(6) as pool:
        return list(pool.map(deployment_log, ran))


def deployment_log(deployment_id: str) -> str:
    return railway("logs", deployment_id, "--deployment", "--filter", '"build-nudge"', "--lines", "5000", "--json")


def railway(*arguments: str) -> str:
    done = subprocess.run(["railway", *arguments], capture_output=True, text=True, timeout=60)
    if done.returncode != 0:
        sys.exit(f"railway {arguments[0]} failed: {done.stderr.strip()[:200]}")
    return done.stdout


def parse(log: str) -> dict[str, dict]:
    decisions = {}
    for line in log.splitlines():
        found = LOG_LINE.search(json.loads(line)["message"]) if line.startswith("{") else None
        if found:
            decision, link, question_id, deck_format, title = found.groups()
            decisions[question_id] = {
                "decision": decision, "link": link, "format": None if deck_format == "None" else deck_format,
                "title": ast.literal_eval(title),
            }
    return decisions


def parse_failures(log: str) -> dict[str, str]:
    failures = {}
    for line in log.splitlines():
        entry = json.loads(line) if line.startswith("{") else {"message": ""}
        found = FAILURE.search(entry["message"])
        if found:
            failures[entry["timestamp"]] = " ".join(found.groups())
    return failures


def report(decisions: dict[str, dict], failures: dict[str, str]) -> str:
    channel = Channel()
    labels = {}
    for questions in load_labels().values():
        labels.update({question_id: label["label"] for question_id, label in questions.items()})
    nudges = {question_id: item for question_id, item in decisions.items() if item["decision"] == "would nudge"}
    later = {question_id: minutes_to_direct_help(channel, question_id) for question_id in nudges}
    answered_later = [minutes for minutes in later.values() if minutes is not None]
    lines = [
        "# Log-only trial", "",
        f"- Questions: {len(decisions)}, of which {len(nudges)} would get a nudge",
        f"- Answered directly after the nudge, within a day: {len(answered_later)} of {len(nudges)}",
        f"- Formats: {counts(item['format'] for item in decisions.values())}",
        f"- Without a title: {sum(item['title'] is None for item in decisions.values())}",
        f"- AI calls that failed: {counts(failures.values()) or 'none'}",
        f"- Labels: {counts((item['decision'], labels.get(key, 'unlabeled')) for key, item in decisions.items())}",
    ]
    for decision in ("would nudge", "asks nothing", "helped"):
        chosen = [question_id for question_id, item in decisions.items() if item["decision"] == decision]
        columns = "| Question | Label | Format | Title | Direct help after | Post |"
        lines += ["", f"## {decision.capitalize()}", "", columns, "|---|---|---|---|---|---|"]
        for question_id in sorted(chosen):
            item = decisions[question_id]
            minutes = minutes_to_direct_help(channel, question_id)
            lines.append("| " + " | ".join([
                f"[open]({item['link']})", labels.get(question_id, ""), item["format"] or "", cell(item["title"] or ""),
                f"{minutes} min" if minutes is not None else "", cell(post(channel, question_id)),
            ]) + " |")
    return "\n".join(lines) + "\n"


def minutes_to_direct_help(channel: Channel, question_id: str) -> int | None:
    index = channel.position.get(int(question_id))
    if index is None:
        return None
    question = channel.messages[index]
    for message in channel.messages[index + 1:]:
        if message.sent_at - question.sent_at > timedelta(days=1):
            return None
        if message.author_id != question.author_id and message.addresses(question.author_id):
            return round((message.sent_at - question.sent_at).total_seconds() / 60)
    return None


def post(channel: Channel, question_id: str) -> str:
    conversation = channel.conversation(question_id)
    return question_text(conversation)[:200] if conversation else ""


def cell(text: str) -> str:
    return " ".join(text.replace("|", "/").split())


def counts(values) -> str:
    return ", ".join(f"{value} {count}" for value, count in Counter(map(str, values)).most_common())


if __name__ == "__main__":
    main()
