import { asJpeg, canCopyImages, renderShareImage } from "../../lib/share-image";

export async function saveNodeAsImage(node: HTMLElement, fileName: string): Promise<boolean> {
  const blob = await buildNodeImage(node);
  if (!blob) {
    return false;
  }
  await saveImageBlob(blob, fileName);
  return true;
}

export async function buildNodeImage(node: HTMLElement, cancelled?: () => boolean): Promise<Blob | null> {
  await Promise.all([...node.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));
  return renderShareImage(node, { pixelRatio: 3, rendered: secondPassDone, filter: shownInImage, cancelled });
}

const shownInImage = (child: HTMLElement) => !(child instanceof HTMLElement && child.dataset.shareHide !== undefined);

const secondPassDone = (_node: HTMLElement, _canvas: HTMLCanvasElement, pass: number) => pass >= 2;

export async function copyImageBlob(image: Blob | Promise<Blob>): Promise<boolean> {
  if (!canCopyImages()) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
    return true;
  } catch {
    return false;
  }
}

export async function copyNodeImage(node: HTMLElement): Promise<boolean> {
  const png = buildNodeImage(node).then((blob) => {
    if (!blob) {
      throw new Error("The panel image did not build");
    }
    return blob;
  });
  return copyImageBlob(png);
}

export function imageFileName(...parts: (string | number)[]): string {
  return `${parts.join("-").toLowerCase().replace(/\s+/g, "-")}.jpg`;
}

export async function saveImageBlob(png: Blob, fileName: string): Promise<void> {
  const blob = await asJpeg(png);
  const file = new File([blob], fileName, { type: blob.type });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
