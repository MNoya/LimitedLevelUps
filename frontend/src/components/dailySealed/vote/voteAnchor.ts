export const VOTE_TAB_ANCHOR = "vote";
const VOTE_BUILD_PREFIX = `${VOTE_TAB_ANCHOR}-`;

export const voteAnchored = () => {
  const anchor = window.location.hash.slice(1);
  return anchor === VOTE_TAB_ANCHOR || anchor.startsWith(VOTE_BUILD_PREFIX);
};

export const anchoredBuildKey = (): string | null => {
  const anchor = window.location.hash.slice(1);
  return anchor.startsWith(VOTE_BUILD_PREFIX) ? anchor.slice(VOTE_BUILD_PREFIX.length) : null;
};

export const voteBuildAnchor = (buildKey: string) => `${VOTE_BUILD_PREFIX}${buildKey}`;
