import type { MouseEvent } from "react";

const WEB_PREFIX = "https://discord.com/";
const APP_PREFIX = "discord://-/";
const APP_WAIT_MS = 800;

export function openDiscordInApp(e: MouseEvent<HTMLAnchorElement>, url: string) {
  if (!url.startsWith(WEB_PREFIX) || !window.matchMedia("(pointer: fine)").matches) {
    return;
  }
  e.preventDefault();
  let appTookFocus = false;
  const markAppTookFocus = () => {
    appTookFocus = true;
  };
  window.addEventListener("blur", markAppTookFocus, { once: true });
  const launcher = document.createElement("iframe");
  launcher.style.display = "none";
  launcher.src = APP_PREFIX + url.slice(WEB_PREFIX.length);
  document.body.appendChild(launcher);
  window.setTimeout(() => {
    window.removeEventListener("blur", markAppTookFocus);
    launcher.remove();
    if (!appTookFocus) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, APP_WAIT_MS);
}
