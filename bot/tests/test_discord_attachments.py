from bot.services.discord_attachments import attachment_identity

ATTACHMENT = "https://cdn.discordapp.com/attachments/1549478898805375037/1549515286112239696/image.png"


def test_identity_ignores_rotating_signature():
    before = f"{ATTACHMENT}?ex=6b0d31d0&is=6b0be050&hm=aaa"
    after = f"{ATTACHMENT}?ex=6b1e5510&is=6b1d0390&hm=bbb"

    same = attachment_identity(before) == attachment_identity(after)

    assert same


def test_identity_tells_replaced_screenshots_apart():
    original = f"{ATTACHMENT}?ex=6b0d31d0&is=6b0be050&hm=aaa"
    replacement = "https://cdn.discordapp.com/attachments/1549478898805375037/1549599999999999999/image.png?ex=6b0d31d0"

    same = attachment_identity(original) == attachment_identity(replacement)

    assert not same
