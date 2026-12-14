import type { To } from "react-router-dom";
import { PhoneMenuButton } from "../AppHeader";
import { MobilePageHeader } from "../PageNav";

export function SetTiersPhoneHeader({ backTo }: { backTo: To }) {
  return <MobilePageHeader backTo={backTo} trailing={<PhoneMenuButton />} />;
}
