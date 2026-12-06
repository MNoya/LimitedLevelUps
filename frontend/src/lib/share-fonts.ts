const GOOGLE_FONTS_CSS =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap";
const MANA_FONT = "https://cdn.jsdelivr.net/npm/mana-font@latest/fonts/mana.woff";
const KEYRUNE_FONT = "https://cdn.jsdelivr.net/npm/keyrune@latest/fonts/keyrune.woff2";

let shareFontCssOnce: Promise<string> | null = null;

export const shareFontCss = () => {
  shareFontCssOnce ??= buildShareFontCss().catch((error) => {
    shareFontCssOnce = null;
    throw error;
  });
  return shareFontCssOnce;
};

const buildShareFontCss = async () => {
  const googleCss = await (await fetch(GOOGLE_FONTS_CSS)).text();
  const latinFaces = [...googleCss.matchAll(/\/\* latin \*\/\s*(@font-face\s*\{[^}]*\})/g)].map((match) => match[1]);
  const faces = [
    `@font-face { font-family: "Bebas Neue"; font-weight: 400; src: url("/fonts/bebas-neue-latin.woff2") format("woff2"); ascent-override: 85%; descent-override: 15%; line-gap-override: 0%; }`,
    `@font-face { font-family: "Mana"; font-weight: normal; src: url("${MANA_FONT}") format("woff"); }`,
    `@font-face { font-family: "Keyrune"; font-weight: normal; src: url("${KEYRUNE_FONT}") format("woff2"); }`,
    ...latinFaces,
  ];
  return (await Promise.all(faces.map(inlineFontUrls))).join("\n");
};

const inlineFontUrls = async (face: string) => {
  let inlined = face;
  for (const [, url] of face.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
    inlined = inlined.replace(url, await dataUrlOf(url));
  }
  return inlined;
};

const dataUrlOf = async (url: string) => {
  const blob = await (await fetch(url)).blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};
