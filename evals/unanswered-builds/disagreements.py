import subprocess
import sys
from types import ModuleType

from conversations import Channel, load_labels

from bot.services import build_questions


def main() -> None:
    other_version = sys.argv[1]
    other = rule_at(other_version)
    messages = Channel().messages
    labeled = {int(question_id) for questions in load_labels().values() for question_id in questions}
    questions = build_questions.find_questions(messages)
    position = {message.id: index for index, message in enumerate(messages)}
    print(f"{len(questions)} questions. Different answers without a label:")
    for question in questions:
        following = messages[position[question.id]:position[question.id] + 500]
        now = build_questions.needs_nudge(question, following)
        before = other.needs_nudge(question, following)
        if now != before and question.id not in labeled:
            print(f"  {question.id}  now {answer(now)}, {other_version} {answer(before)}")


def rule_at(version: str) -> ModuleType:
    path = "bot/services/build_questions.py"
    source = subprocess.run(["git", "show", f"{version}:{path}"], capture_output=True, text=True, check=True).stdout
    module = ModuleType("other_build_questions")
    sys.modules[module.__name__] = module
    exec(compile(source, path, "exec"), module.__dict__)
    return module


def answer(nudge: bool) -> str:
    return "nudge" if nudge else "helped"


if __name__ == "__main__":
    main()
