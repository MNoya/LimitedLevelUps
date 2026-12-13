import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cmd } from "./Cmd";
import { cn } from "../lib/utils";
import { INLINE_TOKEN, firstLinkHref, type WhatsNewImage, type WhatsNewItem } from "../data/whatsNew";

export const WhatsNewItemRow = ({
  item,
  compact = false,
  onNavigate,
}: {
  item: WhatsNewItem;
  compact?: boolean;
  onNavigate?: () => void;
}) => (
  <li
    className={cn(
      "grid grid-cols-[24px_minmax(0,1fr)] items-baseline gap-x-2 leading-snug text-text",
      compact ? "text-[14px]" : "text-[15px]",
    )}
  >
    <span aria-hidden="true" className="pl-1">
      {item.emoji}
    </span>
    <span>{renderInline(item.text, onNavigate)}</span>
    {item.detail && (
      <span className={cn("col-span-2 mt-0.5 pl-2 text-subtle", compact ? "text-[13px]" : "text-[14px]")}>
        {renderInline(item.detail, onNavigate)}
      </span>
    )}
    {item.image && <ItemImage item={item} image={item.image} onNavigate={onNavigate} />}
  </li>
);

const ItemImage = ({
  item,
  image,
  onNavigate,
}: {
  item: WhatsNewItem;
  image: WhatsNewImage;
  onNavigate?: () => void;
}) => {
  const picture = (
    <img
      src={image.src}
      alt={image.alt}
      loading="lazy"
      className="aspect-video w-full rounded border border-border object-cover transition-colors"
    />
  );
  const href = firstLinkHref(item);
  if (!href) {
    return <div className="col-span-2 mt-2">{picture}</div>;
  }
  return (
    <Link to={href} onClick={onNavigate} className="col-span-2 mt-2 block rounded [&>img]:hover:border-green/60">
      {picture}
    </Link>
  );
};

const renderInline = (text: string, onNavigate?: () => void) => {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    nodes.push(text.slice(cursor, match.index));
    const [whole, code, label, href] = match;
    if (code) {
      nodes.push(<Cmd key={match.index}>{code}</Cmd>);
    } else {
      nodes.push(
        <Link key={match.index} to={href} onClick={onNavigate} className="font-semibold text-green hover:underline">
          {label}
        </Link>,
      );
    }
    cursor = match.index + whole.length;
  }
  nodes.push(text.slice(cursor));
  return nodes;
};
