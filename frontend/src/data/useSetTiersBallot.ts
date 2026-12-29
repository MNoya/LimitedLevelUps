import { useAuth } from "../auth/useAuth";
import { browserSetTiers, useBrowserSetTiers } from "./browserSetTiers";
import { editTiersWith, useOwnSetTiers } from "./setTiers";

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

const BROWSER_EDIT = editTiersWith(browserSetTiers.update);
