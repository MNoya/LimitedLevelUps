from bisect import bisect_left
from collections import Counter
from datetime import date, datetime, timedelta

from conversations import Channel

from bot.services.build_questions import NUDGE_AFTER, ChatMessage, find_questions, needs_nudge


def main() -> None:
    channel = Channel()
    questions = find_questions(channel.messages)
    nudged = [question for question in questions if needs_nudge(question, next_hour(channel, question))]
    report("With the help players really got", questions, nudged)
    report("If nobody answered anyone", questions, questions)


def next_hour(channel: Channel, question: ChatMessage) -> list[ChatMessage]:
    messages = []
    for message in channel.messages[channel.position[question.id]:]:
        if message.sent_at - question.sent_at > NUDGE_AFTER:
            break
        messages.append(message)
    return messages


def report(heading: str, questions: list[ChatMessage], nudged: list[ChatMessage]) -> None:
    times = [question.sent_at for question in nudged]
    asked_on = days(questions)
    busiest = ", ".join(f"{day} {count} of {asked_on[day]}" for day, count in days(nudged).most_common(5))
    print(f"\n{heading}: {len(nudged)} nudges for {len(questions)} questions")
    for label, window in (
        ("5 minutes", timedelta(minutes=5)), ("1 hour", timedelta(hours=1)), ("12 hours", timedelta(hours=12)),
    ):
        print(f"  most in {label}: {most_within(times, window)}")
    print(f"  busiest days: {busiest}")


def days(questions: list[ChatMessage]) -> Counter[date]:
    return Counter(question.sent_at.date() for question in questions)


def most_within(times: list[datetime], window: timedelta) -> int:
    most = 0
    for index, start in enumerate(times):
        most = max(most, bisect_left(times, start + window) - index)
    return most


if __name__ == "__main__":
    main()
