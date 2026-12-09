import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "../lib/utils";

export const RankMovement = ({ movement, className }: { movement: number | null; className?: string }) => {
  if (!movement) {
    return <span className={className} />;
  }
  const up = movement > 0;
  return (
    <span className={cn("flex items-center gap-0.5 font-num text-[12px]", up ? "text-green" : "text-red", className)}>
      {up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      {Math.abs(movement)}
    </span>
  );
};
