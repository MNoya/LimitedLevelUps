from bot.listeners.todo_reaction import TITLE_MAX_CHARS, task_title


def test_title_joins_a_multi_line_message_into_one_line():
    title = task_title("  No trek season\nfor cube?  ", 0)

    assert title == "No trek season for cube?"


def test_title_of_a_long_message_stays_within_the_limit():
    title = task_title("x" * 900, 0)

    assert len(title) == TITLE_MAX_CHARS


def test_title_of_an_attachment_only_message_still_has_text():
    title = task_title("", 2)

    assert title
