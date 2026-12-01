"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useActionState, useOptimistic, useRef, useState, useTransition } from "react";
import { Check, Plus, X } from "lucide-react";
import clsx from "clsx";
import { type ActionResult, addSuggestion, loadCatalog, setOpinion, takeOffBuyList, unwantGame, wantGame } from "@/app/actions";
import { buttonClass } from "@/components/ui";
import type { Night } from "@/db/enums";

/**
 * The group's picks for each kind of event, behind a switch that says whose table each is ("Game
 * night, 4 players, heavy games"). Both are rendered up front, so switching is instant; the URL
 * follows along so a reload or a shared link opens the same one.
 */
export function NightPanels({ initial, options, panels }: { initial: Night; options: { night: Night; name: string; detail: string }[]; panels: Partial<Record<Night, ReactNode>> }) {
  const [night, setNight] = useState<Night>(initial);
  const choose = (n: Night) => {
    setNight(n);
    const url = new URL(window.location.href);
    if (n === "casual") url.searchParams.set("night", n);
    else url.searchParams.delete("night");
    window.history.replaceState(null, "", url);
  };
  return (
    <div className="space-y-5">
      {options.length > 1 && (
        <div role="tablist" aria-label="Which kind of event" className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-table p-1 sm:w-fit">
          {options.map((o) => (
            <button
              key={o.night}
              type="button"
              role="tab"
              id={`night-tab-${o.night}`}
              aria-selected={night === o.night}
              aria-controls={`night-${o.night}`}
              onClick={() => choose(o.night)}
              className={clsx("rounded-md px-3 py-1.5 text-left sm:min-w-40", night === o.night ? "bg-card text-ink shadow-token" : "text-slate hover:text-ink")}
            >
              <span className="block text-sm font-medium">{o.name}</span>
              <span className="block text-xs text-slate">{o.detail}</span>
            </button>
          ))}
        </div>
      )}
      {options.map((o) => (
        <div key={o.night} role={options.length > 1 ? "tabpanel" : undefined} id={`night-${o.night}`} aria-labelledby={options.length > 1 ? `night-tab-${o.night}` : undefined} hidden={night !== o.night}>
          {panels[o.night]}
        </div>
      ))}
    </div>
  );
}

/** A grid of cards, the first few shown and the rest a tap away */
export function ShowMore({ children, first = 4, className }: { children: ReactNode[]; first?: number; className?: string }) {
  const [all, setAll] = useState(false);
  const hidden = children.length - first;
  return (
    <div className={className}>
      <ul className="grid gap-3 xl:grid-cols-2">{all || hidden <= 1 ? children : children.slice(0, first)}</ul>
      {!all && hidden > 1 && (
        <button type="button" onClick={() => setAll(true)} className={buttonClass("secondary", "mt-3 w-full py-1.5 sm:w-auto")}>
          Show {hidden} more
        </button>
      )}
    </div>
  );
}

/** Games for 2 at most are left out unless this is on; it changes what's scored, so it reloads */
export function TwoPlayerToggle() {
  const router = useRouter();
  const on = useSearchParams().get("two") === "1";
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={pending}
      onClick={() => {
        const url = new URL(window.location.href);
        if (on) url.searchParams.delete("two");
        else url.searchParams.set("two", "1");
        start(() => router.push(url.pathname + url.search + url.hash, { scroll: false }));
      }}
      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card py-1.5 pr-3 pl-2 text-sm hover:border-ink/40 disabled:opacity-60"
    >
      <span className={clsx("grid size-4 place-items-center rounded border", on ? "border-felt bg-felt text-felt-ink" : "border-line")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
      Include 2-player games
    </button>
  );
}

export function AddSuggestionForm() {
  const ref = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(async (prev, form) => {
    const res = await addSuggestion(prev, form);
    if (res.ok) ref.current?.reset();
    return res;
  }, null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-3">
      <label className="block text-sm font-medium">
        Game
        <input name="name" required placeholder="Its name on BGG" className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm font-normal" />
      </label>
      <label className="block text-sm font-medium">
        Why? <span className="font-normal text-slate">(optional)</span>
        <input name="reason" placeholder="Like Brass, but shorter" className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm font-normal" />
      </label>
      <button className={buttonClass("primary", "self-start")} disabled={pending}>
        {pending ? "Adding…" : "Add to the buy list"}
      </button>
      {state && (
        <p role="status" className={clsx("text-sm", state.ok ? "text-slate" : "text-meeple-red")}>
          {state.ok ? `${state.message ?? "Added."} It has your vote.` : state.error}
        </p>
      )}
    </form>
  );
}

/**
 * "Want it" puts it on the buy list with your vote, and tapping it again takes the vote back
 * (off the list once nobody wants it); "Not for me" rates it so it stops being suggested to you.
 */
export function PickActions({ gameId, wanted, notForMe }: { gameId: number; wanted: boolean; notForMe: boolean }) {
  const [state, setState] = useOptimistic({ wanted, notForMe }, (s, patch: Partial<{ wanted: boolean; notForMe: boolean }>) => ({ ...s, ...patch }));
  const [, start] = useTransition();
  const chip = "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs";
  return (
    <div className="flex shrink-0 gap-1.5">
      <button
        type="button"
        aria-pressed={state.wanted}
        onClick={() =>
          start(async () => {
            if (state.wanted) {
              setState({ wanted: false });
              await unwantGame(gameId);
            } else {
              setState({ wanted: true, notForMe: false });
              await wantGame(gameId);
            }
          })
        }
        title={state.wanted ? "Tap to take your vote back" : undefined}
        className={clsx(chip, "group", state.wanted ? "border-accent/60 font-semibold text-accent hover:border-meeple-red/50 hover:text-meeple-red" : "border-line bg-card hover:border-ink/40")}
      >
        {state.wanted ? (
          <>
            <Check className="size-3.5 group-hover:hidden" />
            <X className="hidden size-3.5 group-hover:block" />
          </>
        ) : (
          <Plus className="size-3.5" />
        )}
        {state.wanted ? "On the buy list" : "Want it"}
      </button>
      <button
        type="button"
        aria-pressed={state.notForMe}
        onClick={() =>
          start(async () => {
            setState({ notForMe: !state.notForMe });
            await setOpinion(gameId, { sentiment: state.notForMe ? null : "nope" });
          })
        }
        className={clsx(chip, state.notForMe ? "border-meeple-red/50 text-meeple-red" : "border-line bg-card text-slate hover:border-ink/40")}
      >
        Not for me
      </button>
    </div>
  );
}

/** On the buy list: take it off for everyone (clears its votes), without saying it's not for you */
export function TakeOffBuyList({ suggestionId, name }: { suggestionId: number; name: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (confirm(`Take ${name} off the buy list? Everyone's votes on it go too.`)) start(async () => void (await takeOffBuyList(suggestionId)));
      }}
      className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-xs text-slate hover:border-ink/40 hover:text-ink"
    >
      <X className="size-3.5" /> Take it off
    </button>
  );
}

export function LoadCatalogButton() {
  const [state, action, pending] = useActionState<ActionResult | null>(() => loadCatalog(), null);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-center justify-center gap-2">
      <button className={buttonClass("secondary")} disabled={pending}>{pending ? "Loading… (about 20 seconds)" : "Load popular games from BGG"}</button>
      {state && !pending && <span className={clsx("text-xs", state.ok ? "text-slate" : "text-meeple-red")}>{state.ok ? state.message : state.error}</span>}
    </form>
  );
}
