import { cn } from "../lib/utils";
import { DiscordIcon } from "./BrandIcons";

export function DiscordSignInButton({
  label,
  onSignIn,
  className,
}: {
  label: string;
  onSignIn: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSignIn}
      className={cn(
        "flex shrink-0 items-center justify-center gap-3 rounded border border-[#5865F2] bg-[#5865F2] px-4 py-2.5 font-display text-[15px] tracking-[0.12em] text-white transition-[filter] hover:brightness-110 lg:text-[17px]",
        className,
      )}
    >
      <DiscordIcon size={20} />
      {label}
    </button>
  );
}
