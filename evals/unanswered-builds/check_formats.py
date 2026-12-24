import sys
from concurrent.futures import ThreadPoolExecutor

from conversations import Channel, image_attachments, load_labels

from bot.config import settings
from bot.services.deck_format import guess_deck_format


def main() -> None:
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 16
    channel = Channel()
    urls = {}
    for questions in load_labels().values():
        for question_id in questions:
            images = image_attachments(channel.raw.get(int(question_id), {"attachments": []}))
            if images and len(urls) < limit:
                urls[question_id] = images[0]["url"]
    with ThreadPoolExecutor(4) as pool:
        guesses = list(pool.map(lambda url: guess_deck_format(url, settings), urls.values()))
    for question_id, guess in zip(urls, guesses):
        print(f"{question_id}  {guess or 'no guess'}")


if __name__ == "__main__":
    main()
