from __future__ import annotations

import pytest

from bot.tasks.build_nudge import nudge_decision


@pytest.mark.parametrize("answer", ["NONE", "none.\n", '"NONE"'])
def test_an_unanswered_post_that_asks_nothing_gets_no_nudge(answer):
    assert nudge_decision(unanswered=True, title_answer=answer) == "asks nothing"


@pytest.mark.parametrize("answer", ["3 cuts?", "", None])
def test_an_unanswered_post_is_nudged_when_the_title_is_written_or_fails(answer):
    assert nudge_decision(unanswered=True, title_answer=answer) == "would nudge"
