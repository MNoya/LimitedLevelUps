from datetime import timedelta


def elapsed_parts(span: timedelta) -> list[tuple[int, str]]:
    span = max(span, timedelta(0))
    minutes = int(span.total_seconds() // 60)
    if span < timedelta(hours=1):
        return [(minutes, "minute")] if minutes else []
    if span < timedelta(hours=48):
        return [(minutes // 60, "hour")]
    return [(span.days, "day")]


def exact_elapsed_parts(span: timedelta) -> list[tuple[int, str]]:
    span = max(span, timedelta(0))
    amounts = [(span.days, "day"), (span.seconds // 3600, "hour"), (span.seconds % 3600 // 60, "minute")]
    return [(amount, unit) for amount, unit in amounts if amount]


def spoken_elapsed(parts: list[tuple[int, str]]) -> str:
    return " ".join(f"{amount} {unit}{'' if amount == 1 else 's'}" for amount, unit in parts)
