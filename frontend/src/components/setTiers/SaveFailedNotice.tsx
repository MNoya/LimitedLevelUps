export const SaveFailedNotice = ({ onRetry }: { onRetry: () => void }) => (
  <div
    role="alert"
    className="fixed left-1/2 top-2 z-[80] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap border border-red bg-bg py-1 pl-4 pr-1 text-[14px] text-text shadow-lg shadow-black/60"
  >
    List not saved
    <button
      type="button"
      onClick={onRetry}
      className="h-10 px-3 font-display text-[15px] tracking-[0.12em] text-green hover:text-white"
    >
      RETRY
    </button>
  </div>
);
