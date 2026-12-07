import { useState, type ButtonHTMLAttributes, type ClipboardEvent, type FormEvent, type ReactNode } from "react";
import { Check, ClipboardPaste, Lock } from "lucide-react";
import { DiscordIcon } from "../BrandIcons";
import { CUT_CORNER_CHAMFER } from "../ChamferCta";
import { seventeenLandsToken, submitJoin, type JoinResult, type JoinStatus } from "../../data/joinApi";

export type PullPhase = "none" | "pulling" | "failed" | "done";

export const JoinSteps = ({
  signedIn,
  onSignIn,
  status,
  pullPhase,
  onJoined,
  onOpenYear,
}: {
  signedIn: boolean;
  onSignIn: () => void;
  status: JoinStatus | undefined;
  pullPhase: PullPhase;
  onJoined: () => void;
  onOpenYear: () => void;
}) => {
  const linked = pullPhase !== "none" || status?.state === "joined";
  return (
    <div className="w-full max-w-[420px] flex flex-col items-stretch gap-4 lg:gap-6 text-left">
      <JoinStep number={1} done={signedIn}>
        {signedIn ? (
          <StepLabel>Logged in with Discord</StepLabel>
        ) : (
          <SolidButton onClick={onSignIn}>
            <DiscordIcon size={18} />
            LOG IN WITH DISCORD
          </SolidButton>
        )}
      </JoinStep>
      <JoinStep number={2} done={linked} muted={!signedIn}>
        {linked ? (
          <StepLabel>17lands linked</StepLabel>
        ) : !signedIn ? (
          <StepLabel>Link your 17lands account</StepLabel>
        ) : status?.state === "left" ? (
          <RejoinButton onJoined={onJoined} />
        ) : (
          <LinkForm
            label={status?.state === "relink" ? "Link your 17lands account again" : "Link your 17lands account"}
            onJoined={onJoined}
          />
        )}
      </JoinStep>
      <JoinStep number={3} done={pullPhase === "done"} muted={!linked} waiting={pullPhase === "pulling"}>
        <PullStep phase={pullPhase} events={status?.fetch?.events ?? 0} onOpenYear={onOpenYear} />
      </JoinStep>
    </div>
  );
};

const JoinStep = ({
  number,
  done = false,
  muted = false,
  waiting = false,
  children,
}: {
  number: number;
  done?: boolean;
  muted?: boolean;
  waiting?: boolean;
  children: ReactNode;
}) => (
  <div className={`flex items-start gap-4 transition-opacity ${muted ? "opacity-60" : ""}`}>
    <span
      className={`${waiting ? "animate-pulse" : ""} shrink-0 w-10 h-10 flex items-center justify-center border border-green font-display text-[24px] leading-none ${
        done ? "bg-green text-bg" : "bg-green/10 text-green pt-[2px]"
      }`}
    >
      {done ? <Check size={22} strokeWidth={3} /> : number}
    </span>
    <div className="flex-1 min-w-0 min-h-10 flex flex-col justify-center items-start gap-3">{children}</div>
  </div>
);

const SolidButton = ({ className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    {...props}
    type={type}
    className={`inline-flex items-center justify-center gap-3 bg-green text-bg font-mono font-bold text-[14px] tracking-[0.12em] px-5 py-3 hover:bg-green-2 disabled:opacity-50 disabled:hover:bg-green transition-colors ${className}`}
    style={{ clipPath: CUT_CORNER_CHAMFER }}
  />
);

const StepLabel = ({ children }: { children: ReactNode }) => (
  <span className="text-[16px] leading-snug text-white">{children}</span>
);

const LinkForm = ({ label, onJoined }: { label: string; onJoined: () => void }) => {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<LinkError | null>(null);
  const canPaste = typeof navigator !== "undefined" && Boolean(navigator.clipboard?.readText) && window.isSecureContext;

  const submit = async (text: string) => {
    if (!seventeenLandsToken(text)) {
      setError(isEventListAddress(text) ? "event_list" : "invalid_format");
      return;
    }
    setError(null);
    setSending(true);
    const result = await submitJoin(text.trim());
    setSending(false);
    if (result === "linked" || result === "relinked" || result === "rejoined" || result === "joined") {
      onJoined();
      return;
    }
    setError(result);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submit(value);
  };

  const onPasteText = (text: string) => {
    setValue(text);
    if (seventeenLandsToken(text)) {
      submit(text);
    }
  };

  const onPasteEvent = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    onPasteText(event.clipboardData.getData("text"));
  };

  const pasteFromClipboard = async () => {
    try {
      onPasteText(await navigator.clipboard.readText());
    } catch {
      setError(null);
    }
  };

  return (
    <>
      <div className="min-h-10 flex items-center">
        <StepLabel>{label}</StepLabel>
      </div>
      <ol className="-ml-14 w-[calc(100%+3.5rem)] flex flex-col gap-1.5 text-[15px] leading-snug text-white/90">
        <WalkthroughStep number={1}>
          Go to{" "}
          <a
            href={SEVENTEEN_LANDS_HISTORY_URL}
            target="_blank"
            rel="noreferrer"
            className="text-[#5ea8e8] hover:underline"
          >
            17lands.com/history/events
          </a>
        </WalkthroughStep>
        <WalkthroughStep number={2}>
          Click the <strong>event history</strong> link
        </WalkthroughStep>
        <WalkthroughStep number={3}>Copy the URL. It looks like:</WalkthroughStep>
      </ol>
      <div className="-ml-14 w-[calc(100%+3.5rem)] flex flex-col gap-3 lg:ml-0 lg:w-full">
        <AddressBarHint />
        <ol start={4} className="lg:-ml-14 text-[15px] leading-snug text-white/90">
          <WalkthroughStep number={4}>Paste it below</WalkthroughStep>
        </ol>
        <form onSubmit={onSubmit} className="w-full flex flex-col gap-3">
          <div className="w-full flex items-center bg-black/40 border border-white/20 focus-within:border-green transition-colors">
            <input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onPaste={onPasteEvent}
              placeholder="www.17lands.com/user_history/..."
              spellCheck={false}
              autoComplete="off"
              aria-label="Your 17lands link"
              className="flex-1 min-w-0 bg-transparent px-3.5 h-12 font-mono text-[14px] text-white placeholder:text-white/35 outline-none"
            />
            {canPaste && (
              <button
                type="button"
                onClick={pasteFromClipboard}
                className="shrink-0 flex items-center gap-1.5 h-12 px-3.5 font-mono font-bold text-[12px] tracking-[0.12em] text-green hover:bg-green/10 transition-colors"
              >
                <ClipboardPaste size={15} />
                PASTE
              </button>
            )}
          </div>
          <SolidButton type="submit" disabled={sending || !value.trim()} className="w-full">
            {sending ? <span className="animate-pulse">CHECKING YOUR LINK</span> : "LINK 17LANDS"}
          </SolidButton>
          {error && <p className="text-[15px] leading-snug text-red">{JOIN_ERRORS[error]}</p>}
          <p className="text-[13px] leading-snug text-subtle">
            Your token is stored securely and only used to fetch your game stats
          </p>
        </form>
      </div>
    </>
  );
};

const WalkthroughStep = ({ number, children }: { number: number; children: ReactNode }) => (
  <li className="list-none grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-1">
    <span className="text-center">{number}.</span>
    <span>{children}</span>
  </li>
);

const SEVENTEEN_LANDS_HISTORY_URL = "https://www.17lands.com/history/events";

type LinkError = JoinResult | "event_list";

const isEventListAddress = (text: string) => text.toLowerCase().includes("17lands.com/history");

const JOIN_ERRORS: Partial<Record<LinkError, ReactNode>> = {
  event_list: (
    <>
      That is your event list. Click the <strong>event history</strong> link and copy that address
    </>
  ),
  invalid_format: "That is not a 17lands link. Copy the full address from your event history page",
  needs_link: "That is not a 17lands link. Copy the full address from your event history page",
  rejected_by_17lands: "17lands did not recognize that link. Copy the full address from your event history page",
  token_in_use: "That 17lands account is already linked to another Discord account",
  too_many_tries: "Too many tries. Wait a few minutes and try again",
  busy: "Still checking your last link. Try again in a moment",
  unreachable: "Could not reach LLU. Try again in a moment",
};

const AddressBarHint = () => (
  <div
    aria-hidden
    className="w-full flex items-center gap-2 h-10 px-3 bg-white/[0.06] border border-white/10 font-mono text-[13px] [@media(max-height:620px)]:hidden"
  >
    <Lock size={13} className="shrink-0 text-white/55" />
    <span className="min-w-0 truncate text-white/70">17lands.com/user_history/</span>
    <span className="shrink-0 px-1.5 py-0.5 bg-green/20 text-green border-b-2 border-green">8f3a1c9e...</span>
  </div>
);

const RejoinButton = ({ onJoined }: { onJoined: () => void }) => {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<JoinResult | null>(null);
  const rejoin = async () => {
    setSending(true);
    const result = await submitJoin(null);
    setSending(false);
    if (result === "rejoined" || result === "joined") {
      onJoined();
      return;
    }
    setError(result);
  };
  return (
    <>
      <SolidButton onClick={rejoin} disabled={sending}>
        {sending ? <span className="animate-pulse">REJOINING</span> : "REJOIN THE LEADERBOARD"}
      </SolidButton>
      {error && <p className="text-[15px] leading-snug text-red">{JOIN_ERRORS[error] ?? JOIN_ERRORS.unreachable}</p>}
    </>
  );
};

const PullStep = ({ phase, events, onOpenYear }: { phase: PullPhase; events: number; onOpenYear: () => void }) => {
  if (phase === "pulling") {
    return <StepLabel>Pulling your drafts from 17lands</StepLabel>;
  }
  if (phase === "done") {
    return <StepLabel>{events === 1 ? "1 draft found" : `${events} drafts found`}</StepLabel>;
  }
  if (phase === "failed") {
    return (
      <>
        <StepLabel>17lands did not answer. Your drafts arrive with the next update</StepLabel>
        <SolidButton onClick={onOpenYear}>OPEN MY YEAR</SolidButton>
      </>
    );
  }
  return <StepLabel>Get your year in review</StepLabel>;
};
