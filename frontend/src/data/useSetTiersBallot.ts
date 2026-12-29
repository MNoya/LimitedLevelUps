import { useAuth } from "../auth/useAuth";
import { browserSetTiers, useBrowserSetTiers } from "./browserSetTiers";
import { arrangeSets, clearSet, placeSet, scoreSet, useOwnSetTiers, type SetTiersEdit } from "./setTiers";

export type SetTiersBallot = ReturnType<typeof useSetTiersBallot>;

export const useSetTiersBallot = () => {
  const { user, loading, signIn } = useAuth();
  const own = useOwnSetTiers(Boolean(user));
  const browserTiers = useBrowserSetTiers();
  if (user) {
    return { ...own, signIn: null };
  }
  return {
    tiers: loading ? null : browserTiers,
    edit: BROWSER_EDIT,
    error: null,
    saveFailed: false,
    save: () => Promise.resolve(),
    signIn: loading ? null : signIn,
  };
};

const BROWSER_EDIT: SetTiersEdit = {
  place: (...placement) => browserSetTiers.update((tiers) => placeSet(tiers, ...placement)),
  score: (code, score) => browserSetTiers.update((tiers) => scoreSet(tiers, code, score)),
  clear: (code) => browserSetTiers.update((tiers) => clearSet(tiers, code)),
  arrange: (order) => browserSetTiers.update((tiers) => arrangeSets(tiers, order)),
};
