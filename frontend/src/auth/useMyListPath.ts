import { SET_TIERS_ENTRY_PATH, setTiersPath } from "../data/setTiersMeta";
import { useOwnPlayerSlug } from "./useOwnPlayerSlug";

export const useMyListPath = () => {
  const { slug } = useOwnPlayerSlug();
  return slug ? setTiersPath(slug) : SET_TIERS_ENTRY_PATH;
};
