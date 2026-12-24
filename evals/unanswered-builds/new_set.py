import random
import sys
from datetime import datetime, timezone

from conversations import Channel, load_labels, save_labels

from bot.services.build_questions import NUDGE_AFTER, find_questions


def main() -> None:
    set_name, count = sys.argv[1], int(sys.argv[2])
    since = datetime.fromisoformat(sys.argv[3] if len(sys.argv) > 3 else "2015-01-01").replace(tzinfo=timezone.utc)
    labels = load_labels()
    if set_name in labels:
        sys.exit(f"{set_name} already exists")
    used = {int(question_id) for questions in labels.values() for question_id in questions}
    messages = Channel().messages
    complete = [
        question.id for question in find_questions(messages)
        if question.id not in used and since <= question.sent_at <= messages[-1].sent_at - NUDGE_AFTER
    ]
    chosen = random.sample(complete, min(count, len(complete)))
    labels[set_name] = {str(question_id): {"label": "unsure", "by": "nobody"} for question_id in chosen}
    save_labels(labels)
    print(f"{set_name}: {len(chosen)} questions to label, picked from {len(complete)}")


if __name__ == "__main__":
    main()
