from bot.mana_cost import castable_with, castable_with_one_color, cost_color_options, is_monocolor_castable_hybrid


def test_cost_color_options_expand_each_hybrid_symbol():
    options = cost_color_options("{2}{G/U}{U/R}")

    assert options == {"UG", "RG", "U", "UR"}


def test_one_color_pays_a_hybrid_only_when_every_symbol_allows_it():
    assert castable_with_one_color("{W/B}{B}", "B")
    assert not castable_with_one_color("{W/B}{B}", "W")
    assert castable_with_one_color("{2/W}{2/W}", "W")
    assert not castable_with_one_color("{R}{W/B}", "W")


def test_a_hybrid_is_one_color_castable_only_when_some_single_color_pays_it():
    assert is_monocolor_castable_hybrid("{1}{G/U}")
    assert not is_monocolor_castable_hybrid("{G/U}{W/B}")
    assert not is_monocolor_castable_hybrid("{1}{G}")


def test_castable_with_a_pair():
    assert castable_with("{G/U}{W/B}", "UB")
    assert not castable_with("{G/U}{W/B}", "UR")
