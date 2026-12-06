import itertools
import re

MANA_COLORS = "WUBRG"
COST_PART_REGEX = re.compile(r"\{([0-9XWUBRGCP/]+)\}")
HYBRID_REGEX = re.compile(r"\w/\w")


def cost_color_options(mana_cost: str) -> set[str]:
    options: set[str] = set()
    for face in mana_cost.split(" // "):
        part_colors: list[set[str]] = []
        for cost_part in COST_PART_REGEX.findall(face.upper()):
            colors = {option for option in cost_part.split("/") if option in MANA_COLORS}
            if colors:
                part_colors.append(colors)
        for combination in itertools.product(*part_colors):
            options.add(sort_colors(set(combination)))
    return options


def has_hybrid_cost(mana_cost: str) -> bool:
    return HYBRID_REGEX.search(mana_cost) is not None


def is_monocolor_castable_hybrid(mana_cost: str) -> bool:
    return has_hybrid_cost(mana_cost) and any(len(option) == 1 for option in cost_color_options(mana_cost))


def castable_with(mana_cost: str, colors: str) -> bool:
    return any(set(option) <= set(colors) for option in cost_color_options(mana_cost))


def castable_with_one_color(mana_cost: str, color: str) -> bool:
    return color in cost_color_options(mana_cost)


def sort_colors(colors: set[str]) -> str:
    return "".join(color for color in MANA_COLORS if color in colors)
