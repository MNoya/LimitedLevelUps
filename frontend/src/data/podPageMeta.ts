export const POD_DRAFTS_TITLE = "Pod Drafts";
export const POD_DRAFTS_SEARCH_TITLE = "Pod Drafts for free on MTG Arena";
export const POD_DRAFTS_DESCRIPTION =
  "Draft every day for free with the Limited Level-Ups community. Draft on Draftmancer and play your pod on MTG Arena. " +
  "Sign up on Discord";

export const POD_GUIDE_TITLE = "Pod Drafts Guide";
export const POD_GUIDE_SEARCH_TITLE = "How to draft for free on MTG Arena";
export const POD_GUIDE_DESCRIPTION =
  "Everything you need for your first pod draft: the daily schedule, drafting on Draftmancer and playing your " +
  "matches on Arena";

export const POD_HEAD_TO_HEAD_PATH = "/pods/head-to-head";
export const POD_HEAD_TO_HEAD_TITLE = "Pod Head to Head";
export const POD_HEAD_TO_HEAD_DESCRIPTION = "Two players' pod record and every match between them";

export function podHeadToHeadPath(opponentSlug: string): string {
  return `${POD_HEAD_TO_HEAD_PATH}/${opponentSlug}`;
}
