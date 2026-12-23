import { useEffect, useState } from "react";

export const useVisibleHeight = (): number | null => {
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const update = () => setHeight(Math.round(viewport.height * viewport.scale));
    update();
    viewport.addEventListener("resize", update);
    return () => viewport.removeEventListener("resize", update);
  }, []);

  return height;
};
