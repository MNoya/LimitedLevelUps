import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isSetCode, type SavedSetCards, type SetCardPool } from "./setCardPool";

const savedSetLoaders = import.meta.glob<SavedSetCards>("./savedSetCards/*.json", { import: "default" });

export function useSetCardPool(setCode: string) {
  const queryClient = useQueryClient();
  const queryKey = ["set-cards", setCode];
  return useQuery({
    queryKey,
    queryFn: async () => {
      const saved = await savedSetLoaders[`./savedSetCards/${setCode}.json`]?.();
      if (!saved) {
        return fetchSetCards(setCode);
      }
      if (!saved.settled) {
        fetchSetCards(setCode).then(
          (latest) => queryClient.setQueryData(queryKey, latest),
          () => undefined,
        );
      }
      return saved.pool;
    },
    staleTime: Infinity,
    enabled: isSetCode(setCode),
  });
}

async function fetchSetCards(setCode: string): Promise<SetCardPool> {
  const response = await fetch(`/api/set-cards/${setCode}`);
  if (!response.ok) {
    throw new Error(`Set cards failed with ${response.status}`);
  }
  return response.json();
}
