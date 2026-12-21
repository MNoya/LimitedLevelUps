import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";

import { createSyncKey, fetchSyncKey, revokeSyncKey } from "../../data/trackerApi";
import { cn } from "../../lib/utils";
import { CopyTextButton } from "../CopyTextButton";
import { Tooltip } from "../Tooltip";
import { SURFACE_BUTTON } from "../pod/review/reviewControls";

export const SyncKeyButton = ({ panelSide = "right" }: { panelSide?: "left" | "right" }) => {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) {
      return;
    }
    const closeOutside = (event: Event) => {
      if (!container.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={container} className="relative">
      <Tooltip label="Arena sync key">
        <button
          type="button"
          aria-label="Arena sync key"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(SURFACE_BUTTON, "rounded-none")}
        >
          <KeyRound size={15} />
        </button>
      </Tooltip>
      {open && <SyncKeyPanel side={panelSide} />}
    </div>
  );
};

const QUERY_KEY = ["tracker-sync-key"];

const SyncKeyPanel = ({ side }: { side: "left" | "right" }) => {
  const queryClient = useQueryClient();
  const [newKey, setNewKey] = useState<string | null>(null);
  const { data: status, isError } = useQuery({ queryKey: QUERY_KEY, queryFn: fetchSyncKey });
  const create = useMutation({
    mutationFn: createSyncKey,
    onSuccess: ({ key, createdAt }) => {
      setNewKey(key);
      queryClient.setQueryData(QUERY_KEY, { createdAt });
    },
  });
  const revoke = useMutation({
    mutationFn: revokeSyncKey,
    onSuccess: (revoked) => {
      setNewKey(null);
      queryClient.setQueryData(QUERY_KEY, revoked);
    },
  });
  const busy = create.isPending || revoke.isPending;
  const failed = isError || create.isError || revoke.isError;
  return (
    <div
      className={cn(
        "absolute top-[calc(100%+8px)] z-30 flex w-[320px] max-w-[calc(100vw-32px)] flex-col gap-3",
        "border border-border2 bg-surface p-4 text-[14px] text-subtle shadow-2xl",
        side === "left" ? "left-0" : "right-0",
      )}
    >
      <p>Your Arena client signs in with this key. A new key stops the old one.</p>
      {status?.createdAt && <p>Created {new Date(status.createdAt).toLocaleDateString()}</p>}
      {newKey && (
        <div className="flex flex-col items-start gap-2 bg-bg p-3">
          <code className="break-all text-text">{newKey}</code>
          <span className="flex items-center gap-x-3">
            <CopyTextButton text={() => newKey} label="COPY" ariaLabel="Copy sync key" />
            Shown only once
          </span>
        </div>
      )}
      {failed && <p className="text-red">That did not work, try again</p>}
      <span className="flex gap-2">
        <button type="button" disabled={busy || !status} onClick={() => create.mutate()} className={SURFACE_BUTTON}>
          {status?.createdAt ? "NEW KEY" : "CREATE KEY"}
        </button>
        {status?.createdAt && (
          <button type="button" disabled={busy} onClick={() => revoke.mutate()} className={SURFACE_BUTTON}>
            REVOKE
          </button>
        )}
      </span>
    </div>
  );
};
