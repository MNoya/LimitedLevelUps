import json
import re
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from conversations import DATA, FOLDER, Channel, Conversation, image_attachments, load_labels, save_labels
from titles import NO_TITLE, load_title_labels, load_titles, question_texts, save_title_label, title_hash

from bot.config import PRODUCTION_GUILD_ID

IMAGE_PATH = re.compile(r"/images/(\d+)")
HELP_CHOICES = {
    "nudge": "1  Nudge, no real help yet",
    "helped": "2  Someone helped",
    "not_a_question": "3  Not asking for help",
    "unsure": "4  Unsure",
}
TITLE_CHOICES = {
    "good": "1  Good, I'd leave it",
    "bad_false": "2  Bad, says something false",
    "bad_side": "3  Bad, misses the main question",
    "bad_unclear": "4  Bad, hard to understand",
}
ASK_HELP = "One hour after the question, should the bot nudge?"
ASK_TITLE = "Does the title name the main question and make sense on its own?"
PORT = 8791


def main() -> None:
    LabelHandler.set_name = sys.argv[1]
    LabelHandler.channel = Channel()
    LabelHandler.names = display_names(LabelHandler.channel)
    LabelHandler.allowed_hosts = (f"localhost:{PORT}", f"{local_network_address()}:{PORT}")
    print("Open", " or ".join(f"http://{host}" for host in LabelHandler.allowed_hosts), flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), LabelHandler).serve_forever()


def display_names(channel: Channel) -> dict[int, str]:
    names = {}
    for message in channel.raw.values():
        replied = message.get("referenced_message")
        people = [message["author"], *message["mentions"], *([replied["author"]] if replied else [])]
        for person in people:
            names[int(person["id"])] = person.get("global_name") or person["username"]
    return names


def local_network_address() -> str:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(("192.0.2.1", 9))
        return probe.getsockname()[0]


class LabelHandler(BaseHTTPRequestHandler):
    allowed_hosts: tuple[str, ...] = ()
    set_name: str
    channel: Channel
    names: dict[int, str]

    def do_GET(self) -> None:
        if self.headers.get("Host") not in self.allowed_hosts:
            self.send_error(403)
        elif self.path == "/data":
            self._send(json.dumps(self._page_data()).encode(), "application/json")
        elif self.path == "/":
            self._send((FOLDER / "label.html").read_bytes(), "text/html; charset=utf-8")
        else:
            self._send_image()

    def do_POST(self) -> None:
        host = self.headers.get("Host")
        if host not in self.allowed_hosts or self.headers.get("Origin") != f"http://{host}":
            self.send_error(403)
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        save = self._save_title_label if self.set_name == "titles" else self._save_help_label
        if save(body.get("id"), body.get("label")):
            self._send(b"{}", "application/json")
        else:
            self.send_error(400)

    def _save_help_label(self, question_id: str, label: str) -> bool:
        labels = load_labels()
        if question_id not in labels[self.set_name] or label not in HELP_CHOICES:
            return False
        labels[self.set_name][question_id] = {"label": label, "by": "owner"}
        save_labels(labels)
        return True

    def _save_title_label(self, question_id: str, label: str) -> bool:
        if question_id not in load_title_labels() or label not in TITLE_CHOICES:
            return False
        titles = load_titles(question_texts(self.channel), write_again=False)
        save_title_label(question_id, titles[question_id], "owner", label)
        return True

    def _page_data(self) -> dict:
        return self._title_page() if self.set_name == "titles" else self._help_page()

    def _title_page(self) -> dict:
        titles = load_titles(question_texts(self.channel), write_again=False)
        cases, reveal, by_owner = [], {}, {}
        for question_id, label in load_title_labels().items():
            conversation = self.channel.conversation(question_id)
            if conversation is None:
                continue
            title = titles[question_id]
            shown = self._shown(question_id, conversation)
            hidden = self._hidden(conversation)
            own = [index for index, message in enumerate(shown["after"]) if message["author"] == "ASKER"]
            shown["after"] = [shown["after"][index] for index in own]
            hidden["after"] = [hidden["after"][index] for index in own]
            cases.append({**shown, "before": [], "title": title or NO_TITLE})
            reveal[question_id] = {**hidden, "before": []}
            if label.get("title") == title_hash(title) and "owner" in label:
                by_owner[question_id] = label["owner"]
        return {
            "ask": ASK_TITLE, "choices": list(TITLE_CHOICES.items()), "cases": cases, "labels": by_owner,
            "opus_labels": {}, "reveal": reveal,
        }

    def _help_page(self) -> dict:
        questions = load_labels()[self.set_name]
        cases, reveal = [], {}
        for question_id in questions:
            conversation = self.channel.conversation(question_id)
            if conversation is not None:
                cases.append(self._shown(question_id, conversation))
                reveal[question_id] = self._hidden(conversation)
        by_owner = {key: value["label"] for key, value in questions.items() if value["by"] == "owner"}
        by_opus = {key: value["label"] for key, value in questions.items() if value["by"] == "opus"}
        return {
            "ask": ASK_HELP, "choices": list(HELP_CHOICES.items()), "cases": cases, "labels": by_owner,
            "opus_labels": by_opus, "reveal": reveal,
        }

    def _shown(self, question_id: str, conversation: Conversation) -> dict:
        raw = self.channel.raw[conversation.question.id]
        return {
            "id": question_id,
            "link": f"https://discord.com/channels/{PRODUCTION_GUILD_ID}/{raw['channel_id']}/{question_id}",
            "before": [conversation.anonymous(message) for message in conversation.before],
            "question": conversation.anonymous(conversation.question),
            "after": [conversation.anonymous(message) for message in conversation.after],
        }

    def _hidden(self, conversation: Conversation) -> dict:
        return {
            "names": {
                pseudonym: self.names.get(user_id, pseudonym)
                for user_id, pseudonym in conversation.pseudonyms.items()
            },
            "before": [self._details(message.id) for message in conversation.before],
            "question": self._details(conversation.question.id),
            "after": [self._details(message.id) for message in conversation.after],
        }

    def _details(self, message_id: int) -> dict:
        return {"images": [attachment["id"] for attachment in image_attachments(self.channel.raw[message_id])]}

    def _send_image(self) -> None:
        match = IMAGE_PATH.fullmatch(self.path)
        image = DATA / "images" / match.group(1) if match else None
        if image is None or not image.exists():
            self.send_error(404)
            return
        self._send(image.read_bytes(), "image/webp")

    def _send(self, payload: bytes, content_type: str) -> None:
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


if __name__ == "__main__":
    main()
