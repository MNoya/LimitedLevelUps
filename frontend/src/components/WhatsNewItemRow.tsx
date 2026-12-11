import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cmd } from "./Cmd";
import { cn } from "../lib/utils";
import type { WhatsNewItem } from "../data/whatsNew";

export const WhatsNewItemRow = ({
  item,
  compact = false,
  onNavigate,
}: {
  item: WhatsNewItem;
  compact?: boolean;
  onNavigate?: () => void;
}) => (
  <li className={cn("flex gap-3 leading-snug text-text", compact ? "text-[14px]" : "text-[15px]")}>
    <span aria-hidden="true" className="w-6 shrink-0 text-center">
      {item.emoji}
    </span>
    <span className="flex flex-col gap-0.5">
      <span>{renderInline(item.text, onNavigate)}</span>
      {item.detail && (
        <span className={cn("text-subtle", compact ? "text-[13px]" : "text-[14px]")}>
          {renderInline(item.detail, onNavigate)}
        </span>
      )}
    </span>
  </li>
);

const INLINE_TOKEN = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;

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
