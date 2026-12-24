import json
from collections.abc import Callable

from conversations import DATA, UNSEEN_SETS, Channel, Conversation, load_labels

from bot.services.build_questions import needs_nudge


def main() -> None:
    channel = Channel()
    labels = load_labels()
    for name, questions in labels.items():
        report(name, questions, channel)
    unseen = {}
    for name in UNSEEN_SETS:
        unseen.update(labels[name])
    report("all unseen", unseen, channel)


def report(name: str, questions: dict[str, dict[str, str]], channel: Channel) -> None:
    conversations = {}
    for question_id in questions:
        conversation = channel.conversation(question_id)
        if conversation is not None and questions[question_id]["label"] != "unsure":
            conversations[question_id] = conversation
    wanted = {question_id: questions[question_id]["label"] == "nudge" for question_id in conversations}
    print(f"\n{name}: {len(conversations)} of {len(questions)} questions, {sum(wanted.values())} deserve a nudge")
    detectors: dict[str, Callable[[Conversation], bool]] = {"silence": nobody_else_wrote, "bot's rule": bots_rule}
    for detector_name, detector in detectors.items():
        predictions = {question_id: detector(conversation) for question_id, conversation in conversations.items()}
        show(detector_name, wanted, predictions)
    for path in sorted(DATA.glob("results_*.json")):
        answers = json.loads(path.read_text())
        if all(question_id in answers for question_id in conversations):
            predictions = {question_id: answers[question_id] == "nudge" for question_id in conversations}
            show(path.stem.removeprefix("results_"), wanted, predictions)


def show(name: str, wanted: dict[str, bool], predictions: dict[str, bool]) -> None:
    right = [question_id for question_id in wanted if predictions[question_id] and wanted[question_id]]
    wrong = [question_id for question_id in wanted if predictions[question_id] and not wanted[question_id]]
    missed = [question_id for question_id in wanted if not predictions[question_id] and wanted[question_id]]
    sent = len(right) + len(wrong)
    precision = f"{len(right) / sent:.0%}" if sent else "n/a"
    deserved = len(right) + len(missed)
    recall = f"{len(right) / deserved:.0%}" if deserved else "n/a"
    print(f"  {name:<12} precision {precision:>4}  recall {recall:>4}  wrong {wrong}  missed {missed}")


def nobody_else_wrote(conversation: Conversation) -> bool:
    return all(message.author_id == conversation.question.author_id for message in conversation.after)


def bots_rule(conversation: Conversation) -> bool:
    return needs_nudge(conversation.question, [*conversation.before, conversation.question, *conversation.after])


if __name__ == "__main__":
    main()
