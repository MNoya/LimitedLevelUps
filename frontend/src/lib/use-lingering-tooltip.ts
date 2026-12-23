import { useCallback, useEffect, useRef, useState } from "react";

export const useLingeringTooltip = () => {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const closeTimer = useRef(0);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const onOpenChange = useCallback((key: string, open: boolean) => {
    if (open) {
      window.clearTimeout(closeTimer.current);
      setOpenKey(key);
      return;
    }
    setOpenKey((current) => {
      if (current === key) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = window.setTimeout(() => setOpenKey(null), LINGER_MS);
      }
      return current;
    });
  }, []);

  const close = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpenKey(null);
  }, []);

  return { openKey, onOpenChange, close };
};

const LINGER_MS = 200;
