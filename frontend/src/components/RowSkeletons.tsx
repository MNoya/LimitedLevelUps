import { cn } from "../lib/utils";

type SkeletonCell = "avatarName" | "text" | "short";

export const RowSkeletons = ({
  count,
  cells,
  gridTemplateColumns,
  rowClassName,
}: {
  count: number;
  cells: SkeletonCell[];
  gridTemplateColumns: string;
  rowClassName: string;
}) => (
  <>
    {Array.from({ length: count }, (_, row) => (
      <div key={row} className={rowClassName} style={{ gridTemplateColumns }}>
        {cells.map((cell, index) => (
          <SkeletonCellBody key={index} cell={cell} />
        ))}
      </div>
    ))}
  </>
);

const SkeletonCellBody = ({ cell }: { cell: SkeletonCell }) => {
  if (cell === "avatarName") {
    return (
      <span className="flex items-center gap-3 min-w-0">
        <span className="h-[30px] w-[30px] shrink-0 bg-surface2 animate-pulse" />
        <span className="h-4 w-32 max-w-full bg-surface2 animate-pulse" />
      </span>
    );
  }
  const width = cell === "text" ? "w-40 max-w-full justify-self-start" : "w-10 justify-self-center";
  return <span className={cn("h-4 bg-surface2 animate-pulse", width)} />;
};
