import { toCanvas } from "html-to-image";
import { shareFontCss } from "./share-fonts";

const MAX_PASSES = 4;

type Rendered = (node: HTMLElement, canvas: HTMLCanvasElement, pass: number) => boolean;

export const renderShareImage = async (
  node: HTMLElement,
  {
    pixelRatio,
    backgroundColor,
    rendered,
    filter,
    cancelled = () => false,
  }: {
    pixelRatio: number;
    backgroundColor?: string;
    rendered: Rendered;
    filter?: (node: HTMLElement) => boolean;
    cancelled?: () => boolean;
  },
) => {
  const options = {
    pixelRatio,
    backgroundColor,
    filter,
    includeQueryParams: true,
    fontEmbedCSS: await shareFontCss(),
  };
  const nextPass = () => {
    if (cancelled()) {
      throw new ImageBuildCancelled();
    }
    return toCanvas(node, options);
  };
  let canvas = await nextPass();
  for (let pass = 1; pass < MAX_PASSES && !rendered(node, canvas, pass); pass++) {
    canvas = await nextPass();
  }
  return new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
};

export class ImageBuildCancelled extends Error {}

export const lastImageDrawn: Rendered = (node, canvas) => {
  const probe = [...node.querySelectorAll("img")].at(-1);
  const context = canvas.getContext("2d");
  if (!probe || !context) {
    return true;
  }
  const stage = node.getBoundingClientRect();
  const art = probe.getBoundingClientRect();
  const scale = canvas.width / stage.width;
  const x = Math.round((art.left - stage.left + art.width / 2) * scale);
  const y = Math.round((art.top - stage.top + art.height / 2) * scale);
  const drawn = context.getImageData(x, y, 1, 1).data;
  const placeholder = getComputedStyle(probe).backgroundColor.match(/\d+/g)?.map(Number) ?? [];
  return placeholder.slice(0, 3).some((channel, index) => Math.abs(channel - drawn[index]) > 2);
};

export const asLosslessWebp = async (png: Blob): Promise<Blob> => {
  const bitmap = await createImageBitmap(png);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  const webp = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 1));
  return webp?.type === "image/webp" ? webp : png;
};

export const canCopyImages =() => typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;

export const deferredBlob = () => {
  let resolve: (blob: Blob) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<Blob>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  promise.catch(() => undefined);
  return { promise, resolve, reject };
};
