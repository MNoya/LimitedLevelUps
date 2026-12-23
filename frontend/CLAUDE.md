# Website

- **Every website change ends with a running server and a URL.** Check it in a browser yourself first. Signed-in pages need `VITE_DATA_MODE=local` and the `local_supabase_proxy`. Close with a `**Check on the site:**` line: the LAN URL on the right path, plus what to click to reach the change.
- **Open the local site at `localhost` in the browser tools, never the LAN IP.** The LAN IP triggers a permission prompt that can't be accepted remotely. The LAN URL is only for the reply.
- **Mixed fonts on one line share a size and a baseline.** Give `font-display` and the body font the same size with `items-baseline`, never `items-center`. If sizes must differ, measure the letters in a screenshot.
- **Website design variants switch from a dev panel, never a URL.** Register them in a `DevStatePanel` backed by `createDevPresetStore`, and remove it once one is picked.
- After a big website launch ships, ask whether it earns a What's New entry using the whats-new skill.

## Mini games

Trophy Mage and Wheel of Fortune live under `frontend/src/components/draftGames/`. Read `spec/trophy-mage.md` or `spec/wheel-of-fortune.md` before changing either, and run `npm test` in `frontend/` after touching their data files.
