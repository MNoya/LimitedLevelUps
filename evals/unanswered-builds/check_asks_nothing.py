from concurrent.futures import ThreadPoolExecutor

from conversations import Channel, load_labels, question_text
from score import bots_rule

from bot.config import settings
from bot.services.deck_title import ask_for_title, asks_nothing


def main() -> None:
    channel = Channel()
    for name, questions in load_labels().items():
        texts = {}
        for question_id, label in questions.items():
            conversation = channel.conversation(question_id)
            if conversation is not None and label["label"] != "unsure" and bots_rule(conversation):
                texts[question_id] = question_text(conversation)
        with ThreadPoolExecutor(4) as pool:
            answers = dict(zip(texts, pool.map(lambda text: ask_for_title(text, settings), texts.values())))
        report(name, questions, answers)


def report(name: str, questions: dict[str, dict[str, str]], answers: dict[str, str | None]) -> None:
    deserved = {question_id for question_id in answers if questions[question_id]["label"] == "nudge"}
    skipped = {question_id for question_id, answer in answers.items() if answer is not None and asks_nothing(answer)}
    kept = answers.keys() - skipped
    print(f"{name}: {len(deserved)} of {len(answers)} nudges deserved, {len(deserved & kept)} of {len(kept)} after")
    print(f"  wrongly skipped {sorted(skipped & deserved)}  without an answer {list(answers.values()).count(None)}")


if __name__ == "__main__":
    main()
