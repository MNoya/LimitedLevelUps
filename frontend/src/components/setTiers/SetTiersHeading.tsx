import type { ReactNode } from "react";
import { useMyListPath } from "../../auth/useMyListPath";
import { SET_RANKING_PATH } from "../../data/setTiersMeta";
import { DiscordSignInButton } from "../DiscordSignInButton";
import { TabLink } from "../TabButton";

export const SetTiersHeading = ({
  active,
  title,
  action,
  signIn,
}: {
  active: "own" | "community";
  title: string;
  action?: ReactNode;
  signIn?: SignInPrompt | null;
}) => {
  const myListPath = useMyListPath();
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      <nav className="flex min-w-0 max-lg:w-[calc(100%-118px)] lg:flex-1 lg:max-w-[400px]">
        <TabLink active={active === "own"} to={myListPath} size="heading">
          MY LIST
        </TabLink>
        <TabLink active={active === "community"} to={SET_RANKING_PATH} size="heading">
          COMMUNITY
        </TabLink>
      </nav>
      {action}
      {signIn ? (
        <DiscordSignInButton
          {...signIn}
          className="order-last h-9 basis-full py-0 leading-none xl:order-none xl:ml-auto xl:h-11 xl:basis-auto"
        />
      ) : null}
    </>
  );
};

export const HeadingRow = ({ children }: { children: ReactNode }) => (
  <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 min-h-10 lg:min-h-11">{children}</div>
);

interface SignInPrompt {
  label: string;
  onSignIn: () => void;
}
