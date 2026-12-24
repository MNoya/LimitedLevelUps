import json
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

import requests
from conversations import DATA, FOLDER, Channel, load_labels

from bot.config import settings
from bot.services.workers_ai import ask_workers_ai

CLAUDE_MODELS = {"haiku": "claude-haiku-5-5", "sonnet": "claude-sonnet-5-6"}
CLOUDFLARE_MODELS = {"gemma": "@cf/google/gemma-4-26b-a4b-it", "qwen": "@cf/qwen/qwen3.8-27b"}
LABEL = re.compile(r"\b(nudge|helped|not_a_question)\b")


def main() -> None:
    model, set_names = sys.argv[1], sys.argv[2:]
    channel = Channel()
    prompt = (FOLDER / "prompt.txt").read_text()
    ask = ask_claude if model in CLAUDE_MODELS else ask_cloudflare
    transcripts = {}
    for set_name in set_names:
        for question_id in load_labels()[set_name]:
            conversation = channel.conversation(question_id)
            if conversation is not None:
                transcripts[question_id] = conversation.transcript()
    with ThreadPoolExecutor(6) as pool:
        replies = list(pool.map(lambda transcript: ask(model, prompt, transcript), transcripts.values()))
    path = DATA / f"results_{model}.json"
    answers = json.loads(path.read_text()) if path.exists() else {}
    failed = 0
    for question_id, reply in zip(transcripts, replies):
        found = LABEL.findall(reply.lower())
        if found:
            answers[question_id] = found[-1]
        else:
            failed += 1
    path.write_text(json.dumps(answers, indent=1))
    print(f"{model}: {len(replies)} questions, {failed} without an answer")


def ask_claude(model: str, prompt: str, transcript: str) -> str:
    command = [
        "claude", "-p", "--model", CLAUDE_MODELS[model], "--effort", "low", "--system-prompt", prompt, "--tools", "",
        "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence",
    ]
    try:
        reply = subprocess.run(
            command, input=transcript, capture_output=True, text=True, timeout=60, cwd=tempfile.gettempdir(),
        )
    except subprocess.TimeoutExpired:
        return ""
    return reply.stdout


def ask_cloudflare(model: str, prompt: str, transcript: str) -> str:
    messages = [{"role": "system", "content": prompt}, {"role": "user", "content": transcript}]
    try:
        return ask_workers_ai(messages, settings, model=CLOUDFLARE_MODELS[model], max_tokens=1500, timeout_s=45)
    except requests.RequestException:
        return ""


if __name__ == "__main__":
    main()
