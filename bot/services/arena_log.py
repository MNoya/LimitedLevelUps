import json
import re
from dataclasses import dataclass
from pathlib import Path

from bot.services.arena_collection import scryfall_set_code

FREE_TIER = "basic"


@dataclass(frozen=True)
class ArenaLogFacts:
    set_by_collation: dict[int, str]
    unlocked_by_track: dict[str, bool]


def read_log_facts(log_path: Path) -> ArenaLogFacts:
    set_by_collation: dict[int, str] = {}
    unlocked_by_track: dict[str, bool] = {}
    track_by_request: dict[str, str] = {}
    answered_track = None
    with open(log_path, encoding="utf-8", errors="replace") as log:
        for line in log:
            for collation_id, set_code in re.findall(r'"CollationId":(\d+),"SetCode":"(\w+)"', line):
                set_by_collation[int(collation_id)] = scryfall_set_code(set_code, "")
            if answered_track:
                unlocked_by_track[answered_track] = _has_paid_tier(line)
            answered_track = None
            request = re.search(r'==> GraphGetGraphState \{"id":"([\w-]+)".*?(BattlePass_\w+)', line)
            if request:
                track_by_request[request.group(1)] = request.group(2)
            answer = re.match(r"<== GraphGetGraphState\(([\w-]+)\)", line)
            if answer:
                answered_track = track_by_request.get(answer.group(1))
    return ArenaLogFacts(set_by_collation, unlocked_by_track)


def _has_paid_tier(graph_state_line: str) -> bool:
    for node in json.loads(graph_state_line)["NodeStates"].values():
        tiers = node.get("TierRewardNodeState", {}).get("CurrentTiers", [])
        if any(tier != FREE_TIER for tier in tiers):
            return True
    return False
