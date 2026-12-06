from bot.http_server import discord_identity_id


def test_the_discord_id_comes_from_the_identity_and_never_from_editable_metadata():
    user = {
        "user_metadata": {"provider_id": "111111111111111111"},
        "identities": [{"provider": "discord", "id": "222222222222222222"}],
    }

    discord_id = discord_identity_id(user)

    assert discord_id == "222222222222222222"


def test_a_login_without_a_discord_identity_has_no_discord_id():
    user = {
        "user_metadata": {"provider_id": "111111111111111111"},
        "identities": [{"provider": "google", "id": "333333333333333333"}],
    }

    discord_id = discord_identity_id(user)

    assert discord_id is None
