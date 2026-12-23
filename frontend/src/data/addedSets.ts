import { useEffect, useState } from "react";
import { readJson, writeJson } from "../lib/stored-json";

export const useAddedSets = () => {
  const [added, setAdded] = useState<string[]>(storedCodes);
  useEffect(() => writeJson(ADDED_SETS_KEY, added), [added]);
  return [added, setAdded] as const;
};

const ADDED_SETS_KEY = "setTiersAddedSets";

const storedCodes = (): string[] => {
  const stored = readJson<unknown>(ADDED_SETS_KEY, []);
  return Array.isArray(stored) ? stored.filter((code) => typeof code === "string") : [];
};
