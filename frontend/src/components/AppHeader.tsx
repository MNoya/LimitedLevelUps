import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, LogOut, User } from "lucide-react";
import {
  GiCardPick,
  GiRoundTable,
  Gift,
  Hammer,
  House,
  Megaphone,
  MdVideoLibrary,
  Rocket,
  TbListNumbers,
  Trophy,
} from "./Icons";
import { DiscordIcon } from "./BrandIcons";
import { ALogo, AWordmark, SetGlyph } from "./Brand";
import { cn } from "../lib/utils";
import { useBodyScrollLock } from "../lib/use-body-scroll-lock";
import { useIsMobile } from "../lib/use-is-mobile";
import { useAuth } from "../auth/useAuth";
import {
  useFantasyEventState,
  useP0P1FeaturedContest,
  useP0P1Picks,
  useP0P1Ratings,
  useMyProfilePath,
} from "../data/hooks";
import { slotsForSet } from "../data/p0p1Slots";
import { p0p1DevEnabled, p0p1Now, useP0P1DevPreset } from "../data/p0p1DevState";
import { deriveP0P1Phase } from "../data/useP0P1Ballot";
import type { P0P1Phase } from "../data/p0p1Results";
import { WRAPPED_IN_NAV, WRAPPED_YEAR } from "../data/wrapped";
import { UpdatesButton, WhatsNewDot } from "./UpdatesButton";
import { LATEST_FEATURE, plainText, useMarkSeenOnLatestFeature, useWhatsNewUnseen } from "../data/whatsNew";
import { SET_POLL_PATH } from "../data/setPollMeta";
import {
  fantasyEventPath,
  fantasyNavEvent,
  fantasyNavLabel,
  nextUpFantasyEvent,
  PRO_PLAY_BASE,
  type FantasyEventEntry,
} from "./fantasy/fantasyEvents";
import { prefetchProPlay, prefetchProPlayWhenIdle } from "./fantasy/proPlayChunks";
import { devPresetState, useFantasyDevPreset } from "./fantasy/fantasyDevState";

// Top-of-page chrome shared across the whole community site. The brand mark is
// the Home link; each section is a nav tab.

type NavIcon = ComponentType<{ size?: number | string; className?: string }>;

type NavItem = {
  label: string;
  icon: NavIcon;
  iconSize?: number;
  leading?: ReactNode;
  menuLeading?: ReactNode;
  tight?: boolean;
  featured?: boolean;
  badge?: (props: { active: boolean }) => JSX.Element | null;
  menuBadge?: (props: { active: boolean }) => JSX.Element | null;
  to: string;
  match: (path: string) => boolean;
  prefetch?: () => void;
};

const FANTASY_NAV_EVENT = fantasyNavEvent(new Date());

const WRAPPED_NAV_ITEM: NavItem = {
  label: "WRAPPED",
  icon: Gift,
  featured: true,
  badge: WrappedBadge,
  menuBadge: WrappedMenuBadge,
  to: `/wrapped/${WRAPPED_YEAR}`,
  match: (p) => p.startsWith("/wrapped"),
};

const NAV: NavItem[] = [
  {
    label: "P0 P1",
    icon: GiCardPick,
    iconSize: 21,
    badge: P0P1Badge,
    menuBadge: P0P1MenuBadge,
    to: "/p0p1",
    match: (p) => p.startsWith("/p0p1"),
  },
  { label: "EPISODES", icon: MdVideoLibrary, to: "/episodes", match: (p) => p.startsWith("/episodes") },
  { label: "TIER LIST", icon: TbListNumbers, to: "/tier-list", match: (p) => p.startsWith("/tier-list") },
  {
    label: "LEADERBOARD",
    icon: Trophy,
    to: "/leaderboard",
    match: (p) => p === "/leaderboard" || p.startsWith("/leaderboard/") || p.startsWith("/player/"),
  },
  { label: "POD DRAFTS", icon: GiRoundTable, iconSize: 23, to: "/pods", match: (p) => p.startsWith("/pods") },
  { label: "COMMUNITY", icon: Rocket, to: "/community", match: (p) => p.startsWith("/community") },
  {
    label: "TOOLS",
    icon: Hammer,
    to: "/tools",
    match: (p) => p.startsWith("/tools") || p.startsWith("/wheel-of-fortune") || p.startsWith("/trophy-mage"),
  },
];

const HOME_ITEM: NavItem = { label: "HOME", icon: House, to: "/", match: (p) => p === "/" };

const NAV_ITEM_CLASS = "h-12 px-5 inline-flex items-center no-underline border transition-colors whitespace-nowrap";

const MENU_ROW_CLASS =
  "flex items-center gap-4 min-h-[var(--menu-row-h,54px)] px-5 font-display text-[17px] tracking-[0.14em] border-b border-border transition-colors";

export function AppHeader({
  subtitle = "LEADERBOARD",
  subtitleShort,
  phoneTitle,
  titleHref,
  fill = false,
}: {
  subtitle?: string;
  subtitleShort?: string;
  phoneTitle?: ReactNode;
  titleHref?: string;
  fill?: boolean;
}) {
  const loc = useLocation();
  const isMobile = useIsMobile();
  const [menuOpen, setMenuOpen] = useState(false);
  const nav = useMemo(() => navItemsFor(loc.pathname), [loc.pathname]);
  useMarkSeenOnLatestFeature(loc.pathname);
  const [visibleCount, setVisibleCount] = useState(nav.length);
  const brandHref = "/";

  const headerRef = useRef<HTMLElement>(null);
  const brandRef = useRef<HTMLDivElement>(null);
  const navMeasureRef = useRef<HTMLDivElement>(null);
  const authMeasureRef = useRef<HTMLSpanElement>(null);

  useEffect(() => (FANTASY_NAV_EVENT ? prefetchProPlayWhenIdle() : undefined), []);

  // Close the open menu whenever the route changes so it doesn't linger.
  useEffect(() => {
    setMenuOpen(false);
  }, [loc.pathname]);

  useBodyScrollLock(menuOpen);

  // Show as many leading nav tabs as share the row with brand + auth; the rest
  // spill into the menu. So adding categories never needs a hand-tuned breakpoint.
  useLayoutEffect(() => {
    const header = headerRef.current;
    const brand = brandRef.current;
    const measure = navMeasureRef.current;
    const authMeasure = authMeasureRef.current;
    if (!header || !brand || !measure) return;
    const GAP_BRAND = 32;
    const GROUP_GAP = 4;
    const NAV_GAP = 8;
    const MENU_BUTTON = 48;
    const UPDATES_BUTTON = 48;
    const evaluate = () => {
      if (isMobile) {
        setVisibleCount(0);
        return;
      }
      const styles = getComputedStyle(header);
      const avail = header.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      const authWidth = authMeasure ? authMeasure.scrollWidth : 0;
      const itemWidths = Array.from(measure.children).map((el) => (el as HTMLElement).scrollWidth);
      const navWidth = (k: number) =>
        k === 0 ? 0 : itemWidths.slice(0, k).reduce((sum, w) => sum + w, 0) + NAV_GAP * (k - 1);
      const fits = (k: number, withMenu: boolean) => {
        const tabs = navWidth(k) + (k > 0 ? GROUP_GAP : 0);
        const menu = withMenu ? GROUP_GAP + MENU_BUTTON : 0;
        return brand.scrollWidth + GAP_BRAND + tabs + GROUP_GAP + UPDATES_BUTTON + authWidth + menu <= avail;
      };
      if (fits(itemWidths.length, false)) {
        setVisibleCount(itemWidths.length);
        return;
      }
      let count = itemWidths.length - 1;
      while (count > 0 && !fits(count, true)) {
        count--;
      }
      setVisibleCount(count);
    };
    const ro = new ResizeObserver(evaluate);
    ro.observe(header);
    ro.observe(brand);
    ro.observe(measure);
    evaluate();
    return () => ro.disconnect();
  }, [isMobile, subtitle]);

  const hasMenu = isMobile || visibleCount < nav.length;
  const narrowPhone = useIsMobile(420);
  const updatesInMenu = narrowPhone || (isMobile && isFocusedPage(loc.pathname));
  const whatsNewUnseen = useWhatsNewUnseen();

  useEffect(() => {
    if (!hasMenu) setMenuOpen(false);
  }, [hasMenu]);

  return (
    <header
      ref={headerRef}
      className={cn(
        "border-b border-border flex items-center justify-between bg-bg shrink-0 relative",
        isMobile ? "py-1.5 px-3" : "py-4 pl-10 pr-10",
      )}
      style={fill && !isMobile ? { paddingRight: "calc(2.5rem + var(--app-scrollbar, 0px))" } : undefined}
    >
      <div
        ref={brandRef}
        className={cn("flex items-center", isMobile ? "min-w-0 gap-3 pl-2" : "shrink-0 gap-6 pl-[13px]")}
      >
        <Link
          to={brandHref}
          aria-label="Limited Level-Ups home"
          className="flex items-center justify-center shrink-0 overflow-visible"
          style={{ height: isMobile ? 44 : 64 }}
        >
          <ALogo size={isMobile ? 42 : 55} />
        </Link>
        {isMobile && phoneTitle ? (
          <Link
            to={titleHref ?? brandHref}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 no-underline"
          >
            {phoneTitle}
          </Link>
        ) : (
          <Link to={titleHref ?? brandHref} className="min-w-0 no-underline">
            <AWordmark size={isMobile ? "sm" : "lg"} subtitle={subtitle} subtitleShort={subtitleShort} />
          </Link>
        )}
      </div>

      <div
        ref={navMeasureRef}
        aria-hidden="true"
        className="absolute -left-[9999px] top-0 flex gap-2 font-display text-[19px] tracking-[0.14em]"
      >
        {nav.map((n) => (
          <span key={n.label} className={cn(NAV_ITEM_CLASS, n.leading && "gap-2", n.tight && "px-3")}>
            {n.leading}
            {n.label}
          </span>
        ))}
      </div>
      <span
        ref={authMeasureRef}
        aria-hidden="true"
        className={cn("absolute -left-[9999px] top-0 font-display text-[19px] tracking-[0.14em]", NAV_ITEM_CLASS)}
      >
        LOG IN
      </span>

      <div className="flex shrink-0 items-center gap-1">
        {!isMobile && visibleCount > 0 && (
          <nav className="flex gap-2 font-display text-[19px] tracking-[0.14em]">
            {nav.slice(0, visibleCount).map((n) => {
              const active = n.match(loc.pathname);
              return (
                <Link
                  key={n.label}
                  to={n.to}
                  onMouseEnter={n.prefetch}
                  onFocus={n.prefetch}
                  onTouchStart={n.prefetch}
                  className={cn(
                    NAV_ITEM_CLASS,
                    n.badge && "relative",
                    n.leading && "gap-2",
                    n.tight && "px-3",
                    active
                      ? "text-bg bg-green border-green"
                      : n.featured
                        ? "text-green border-green bg-green/10 hover:bg-green/20"
                        : "text-text border-transparent hover:bg-surface hover:text-green",
                  )}
                >
                  {n.featured && !active && <span aria-hidden className="nav-foil" />}
                  {n.leading}
                  {n.label}
                  {n.badge && <n.badge active={active} />}
                </Link>
              );
            })}
          </nav>
        )}
        {!updatesInMenu && <UpdatesButton />}
        {!isMobile && <DesktopAuth />}

        {hasMenu && (
          <MenuToggle
            open={menuOpen}
            onToggle={() => setMenuOpen((o) => !o)}
            dot={updatesInMenu && whatsNewUnseen}
            sizeClass="w-12 h-12 text-[28px]"
          />
        )}
      </div>

      {hasMenu && menuOpen && (
        <MobileMenu
          items={isMobile ? [HOME_ITEM, ...nav] : nav.slice(visibleCount)}
          includeWhatsNew={updatesInMenu}
          includeAuth={isMobile}
          pathname={loc.pathname}
          onClose={() => setMenuOpen(false)}
        />
      )}
    </header>
  );
}

export function PhoneMenuButton() {
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const items = useMemo(() => [HOME_ITEM, ...navItemsFor(loc.pathname)], [loc.pathname]);
  const whatsNewUnseen = useWhatsNewUnseen();

  useEffect(() => {
    setOpen(false);
  }, [loc.pathname]);

  useBodyScrollLock(open);

  return (
    <>
      <MenuToggle
        open={open}
        onToggle={() => setOpen((o) => !o)}
        dot={whatsNewUnseen}
        sizeClass="w-7 h-7 -my-[7px] text-[22px]"
      />
      {open && (
        <MobileMenu items={items} includeWhatsNew includeAuth pathname={loc.pathname} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function MenuToggle({
  open,
  onToggle,
  dot,
  sizeClass,
}: {
  open: boolean;
  onToggle: () => void;
  dot: boolean;
  sizeClass: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={open ? "Close menu" : "Open menu"}
      aria-expanded={open}
      className={cn(
        "relative border flex items-center justify-center cursor-pointer transition-colors",
        sizeClass,
        open ? "border-green text-green bg-surface" : "border-border2 text-muted bg-transparent",
      )}
    >
      <span className="leading-none">{open ? "×" : "≡"}</span>
      {dot && !open && <WhatsNewDot />}
    </button>
  );
}

function DesktopAuth() {
  const { user, loading, signIn, signOut } = useAuth();
  const { path: myProfilePath } = useMyProfilePath(user?.discordId);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handle = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  if (loading) return null;

  if (!user) {
    return (
      <button
        type="button"
        onClick={signIn}
        className={cn(
          NAV_ITEM_CLASS,
          "inline-flex items-center gap-2.5 font-display text-[19px] tracking-[0.14em] cursor-pointer text-text border-border hover:bg-surface bg-transparent",
        )}
      >
        <DiscordIcon size={19} />
        LOG IN
      </button>
    );
  }

  const avatar = (size: string, text: string) =>
    user.avatarUrl ? (
      <img src={user.avatarUrl} alt="" className={cn(size, "rounded-full")} />
    ) : (
      <div
        className={cn(
          size,
          "rounded-full bg-surface2 flex items-center justify-center text-subtle font-semibold",
          text,
        )}
      >
        {user.username.charAt(0).toUpperCase()}
      </div>
    );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex items-center gap-2.5 cursor-pointer bg-transparent border rounded-full pl-1.5 pr-2.5 py-1.5 transition-colors",
          open ? "bg-surface border-border" : "border-transparent hover:bg-surface hover:border-border",
        )}
      >
        {avatar("w-9 h-9", "text-[15px]")}
        <span className="text-text text-[15px] font-medium max-w-[160px] truncate">{user.username}</span>
        <ChevronDown size={16} className={cn("text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-56 bg-surface border border-border2 rounded-lg shadow-xl shadow-black/40 overflow-hidden z-50 animate-fadeUpIn">
          {myProfilePath && (
            <Link
              to={myProfilePath}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2.5 font-display text-[15px] tracking-[0.14em] no-underline text-subtle hover:bg-surface2 hover:text-green transition-colors"
            >
              <User size={16} />
              MY PROFILE
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              signOut();
              setOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 font-display text-[15px] tracking-[0.14em] text-subtle hover:bg-surface2 hover:text-green cursor-pointer bg-transparent border-none transition-colors"
          >
            <LogOut size={16} />
            LOG OUT
          </button>
        </div>
      )}
    </div>
  );
}

function MobileMenu({
  items,
  includeAuth,
  includeWhatsNew,
  pathname,
  onClose,
}: {
  items: NavItem[];
  includeAuth: boolean;
  includeWhatsNew: boolean;
  pathname: string;
  onClose: () => void;
}) {
  const { user, loading, signIn, signOut } = useAuth();
  const { path: myProfilePath } = useMyProfilePath(user?.discordId);
  const authRows = includeAuth && !loading ? (user ? 2 : 1) : 0;
  const fitRowsToScreen = includeAuth
    ? ({
        "--menu-row-h": fittedMenuRowHeight(items.length + authRows + (includeWhatsNew ? 1 : 0)),
      } as React.CSSProperties)
    : undefined;

  const avatarEl =
    user &&
    (user.avatarUrl ? (
      <img src={user.avatarUrl} alt="" className="w-6 h-6 rounded-full" />
    ) : (
      <div className="w-6 h-6 rounded-full bg-surface" />
    ));

  return (
    <>
      <div
        onClick={onClose}
        className={cn(
          "z-30",
          includeAuth ? "absolute top-full left-0 right-0 h-screen bg-black/60" : "fixed inset-0 bg-transparent",
        )}
        aria-hidden="true"
      />
      <nav
        className={cn(
          "absolute top-full z-40 flex flex-col bg-bg",
          includeAuth
            ? "right-0 left-0 border-b border-border"
            : "right-10 mt-1 w-[300px] border border-border2 shadow-2xl [&>*:last-child]:border-b-0",
        )}
        role="menu"
        style={fitRowsToScreen}
      >
        {includeAuth &&
          !loading &&
          user &&
          (myProfilePath ? (
            <Link
              to={myProfilePath}
              onClick={onClose}
              role="menuitem"
              className={cn(MENU_ROW_CLASS, "no-underline text-text bg-transparent hover:bg-surface")}
            >
              <MenuIconSlot>{avatarEl}</MenuIconSlot>
              MY PROFILE
            </Link>
          ) : (
            <div className={cn(MENU_ROW_CLASS, "font-sans tracking-normal")}>
              <MenuIconSlot>{avatarEl}</MenuIconSlot>
              <span className="text-text text-sm truncate">{user.username}</span>
            </div>
          ))}
        {items.map((n) => {
          const active = n.match(pathname);
          return (
            <Link
              key={n.label}
              to={n.to}
              onMouseEnter={n.prefetch}
              onFocus={n.prefetch}
              onTouchStart={n.prefetch}
              role="menuitem"
              className={cn(
                MENU_ROW_CLASS,
                "no-underline",
                !includeAuth && "flex-row-reverse",
                active
                  ? "bg-green text-bg"
                  : n.featured
                    ? "text-green bg-green/10 hover:bg-green/20"
                    : "text-text bg-transparent hover:bg-surface",
              )}
            >
              <MenuIconSlot>
                {n.menuLeading ?? (
                  <n.icon
                    size={n.iconSize ?? 19}
                    className={active ? "text-bg" : n.featured ? "text-green" : "text-muted"}
                  />
                )}
              </MenuIconSlot>
              {n.label}
              {n.menuBadge && <n.menuBadge active={active} />}
            </Link>
          );
        })}
        {includeWhatsNew && <WhatsNewMenuRow onClose={onClose} />}
        {includeAuth && !loading && !user && (
          <button
            type="button"
            onClick={() => {
              signIn();
              onClose();
            }}
            role="menuitem"
            className={cn(
              MENU_ROW_CLASS,
              "text-text bg-transparent hover:bg-surface cursor-pointer border-x-0 border-t-0",
            )}
          >
            <MenuIconSlot>
              <DiscordIcon size={19} />
            </MenuIconSlot>
            LOG IN
          </button>
        )}
        {includeAuth && !loading && user && (
          <button
            type="button"
            onClick={() => {
              signOut();
              onClose();
            }}
            role="menuitem"
            className={cn(
              MENU_ROW_CLASS,
              "text-text bg-transparent hover:bg-surface cursor-pointer border-x-0 border-t-0",
            )}
          >
            <MenuIconSlot>
              <LogOut size={19} className="text-muted" />
            </MenuIconSlot>
            LOG OUT
          </button>
        )}
      </nav>
    </>
  );
}

function WhatsNewMenuRow({ onClose }: { onClose: () => void }) {
  const unseen = useWhatsNewUnseen();
  return (
    <Link
      to="/whats-new"
      onClick={onClose}
      role="menuitem"
      className={cn(MENU_ROW_CLASS, "py-2 no-underline text-text bg-surface hover:bg-surface2")}
    >
      <MenuIconSlot>
        <Megaphone size={19} className={unseen ? "text-green" : "text-muted"} />
      </MenuIconSlot>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        WHAT'S NEW
        {unseen && LATEST_FEATURE && (
          <span className="truncate font-body text-[14px] leading-snug tracking-normal text-subtle">
            <span className="mr-1.5 font-semibold text-green">New</span>
            {plainText(LATEST_FEATURE.text)}
          </span>
        )}
      </span>
      {unseen && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-green" />}
    </Link>
  );
}

function MenuIconSlot({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <span aria-hidden="true" className="w-6 flex items-center justify-center shrink-0 -translate-y-px">
      {children}
    </span>
  );
}

function useP0P1BadgeState() {
  const { user } = useAuth();
  const featured = useP0P1FeaturedContest();
  const setCode = featured?.code;
  const { data: picks } = useP0P1Picks(user ? setCode : undefined);
  const { data: snapshot, isLoading: snapshotLoading } = useP0P1Ratings(setCode ?? "");
  const devPreset = useP0P1DevPreset();
  const devActive = p0p1DevEnabled && devPreset !== "live";
  const now = p0p1Now(featured?.scoringDate);
  const isPastDeadline = featured ? now > featured.votingDeadline.getTime() : false;
  const isPastScoringDate = featured ? now >= featured.scoringDate.getTime() : false;
  const phase = deriveP0P1Phase(
    isPastDeadline,
    isPastScoringDate,
    snapshot ?? undefined,
    Boolean(snapshot),
    snapshotLoading,
    devActive ? devPreset : "live",
  );
  const filled = user ? (picks?.length ?? 0) : 0;
  return { user, phase, filled, total: setCode ? slotsForSet(setCode).length : 0, setCode };
}

function p0p1BadgeLabel(phase: P0P1Phase): string | null {
  if (phase === "final") return "RESULTS";
  if (phase === "midway" || phase === "postVoting") return "PRELIM DATA";
  return null;
}

function P0P1Badge({ active }: { active: boolean }) {
  const { user, phase, filled, total } = useP0P1BadgeState();
  if (phase === "loading") return null;

  const pill = navPillClass(active);

  const label = p0p1BadgeLabel(phase);
  if (label) {
    return <span className={cn(pill, "left-1/2 -translate-x-1/2 whitespace-nowrap")}>{label}</span>;
  }
  return <span className={cn(pill, "-right-1.5")}>{p0p1VotingLabel(Boolean(user), filled, total)}</span>;
}

function WrappedBadge({ active }: { active: boolean }) {
  return <span className={cn(navPillClass(active), "left-1/2 -translate-x-1/2")}>{WRAPPED_YEAR}</span>;
}

function WrappedMenuBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn("ml-3 text-[14px] font-semibold font-sans tracking-[0.08em]", active ? "text-bg" : "text-green")}
    >
      {WRAPPED_YEAR}
    </span>
  );
}

function p0p1VotingLabel(signedIn: boolean, filled: number, total: number): string {
  if (!signedIn || filled === 0) return "OPEN";
  if (filled === total) return "VOTED!";
  return `${filled}/${total}`;
}

function P0P1MenuBadge({ active }: { active: boolean }) {
  const { user, phase, filled, total, setCode } = useP0P1BadgeState();
  if (phase === "loading") return null;

  const wrap = cn(
    "ml-3 inline-flex items-center gap-2 text-[14px] font-semibold font-sans tracking-[0.08em]",
    active ? "text-bg" : "text-green",
  );

  return (
    <span className={wrap}>
      {p0p1BadgeLabel(phase) ?? p0p1VotingLabel(Boolean(user), filled, total)}
      {setCode && <SetGlyph code={setCode} size={16} className={active ? "text-bg" : "text-green"} />}
    </span>
  );
}

export function sectionLabelFor(pathname: string): string {
  for (const item of navItemsFor(pathname)) {
    if (item.match(pathname)) {
      return item.label;
    }
  }
  return "";
}

function isFocusedPage(pathname: string): boolean {
  return FOCUSED_PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

const FOCUSED_PAGE_PREFIXES = [SET_POLL_PATH, "/tools", "/daily-sealed", "/wheel-of-fortune", "/trophy-mage"];

function navItemsFor(pathname: string): NavItem[] {
  const fantasyEvent = FANTASY_NAV_EVENT ?? (isProPlayPath(pathname) ? nextUpFantasyEvent(new Date()) : undefined);
  const sections = WRAPPED_IN_NAV || pathname.startsWith("/wrapped") ? [WRAPPED_NAV_ITEM, ...NAV] : NAV;
  return fantasyEvent ? [fantasyNavItem(fantasyEvent), ...sections] : sections;
}

function fantasyNavItem(event: FantasyEventEntry): NavItem {
  return {
    label: "PRO PLAY",
    icon: Trophy,
    leading: event.crest ? (
      <img src={event.crest} alt="" className="h-[34px] w-auto max-w-none shrink-0 -my-2 -translate-y-[3px]" />
    ) : undefined,
    tight: true,
    menuLeading: event.crest ? <img src={event.crest} alt="" className="w-6 h-auto max-w-none" /> : undefined,
    badge: ({ active }) => (
      <span className={cn(navPillClass(active), "-right-1.5 whitespace-nowrap")}>
        <ProPlayNavLabel event={event} />
      </span>
    ),
    menuBadge: ({ active }) => (
      <span
        className={cn("ml-3 text-[14px] font-semibold font-sans tracking-[0.08em]", active ? "text-bg" : "text-green")}
      >
        <ProPlayNavLabel event={event} />
      </span>
    ),
    to: fantasyEventPath(event),
    match: isProPlayPath,
    prefetch: prefetchProPlay,
  };
}

function ProPlayNavLabel({ event }: { event: FantasyEventEntry }) {
  const preset = useFantasyDevPreset(event);
  const now = Date.now();
  const lockPassed = now >= new Date(event.picksLockAt).getTime();
  const { data: storedState } = useFantasyEventState(event.code, preset !== "live" || lockPassed);
  const state = storedState && preset !== "live" ? devPresetState(preset, storedState, event, now) : storedState;
  return <>{fantasyNavLabel(event, new Date(now), state ?? null)}</>;
}

function isProPlayPath(pathname: string): boolean {
  return pathname === PRO_PLAY_BASE || pathname.startsWith(`${PRO_PLAY_BASE}/`);
}

function navPillClass(active: boolean): string {
  return cn(
    "absolute -top-2.5 z-10 rounded-full border border-green px-1.5 pt-[3px] pb-px text-[10px] leading-none",
    "font-sans font-bold tracking-wide",
    active ? "bg-bg text-green" : "bg-green text-bg",
  );
}

function fittedMenuRowHeight(rows: number): string {
  const headerHeight = 56;
  return `clamp(40px, calc((100dvh - ${headerHeight}px) / ${rows}), 54px)`;
}
