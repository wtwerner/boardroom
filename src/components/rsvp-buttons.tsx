"use client";

import { useOptimistic, useState, useTransition } from "react";
import clsx from "clsx";
import { Check, CircleHelp, X } from "lucide-react";
import { setRsvp } from "@/app/actions";
import type { RsvpStatus } from "@/db/enums";

const ANSWERS = [
  { status: "going", label: "Going", icon: Check },
  { status: "maybe", label: "Maybe", icon: CircleHelp },
  { status: "declined", label: "Can't", icon: X },
] as const satisfies readonly { status: RsvpStatus; label: string; icon: unknown }[];

/**
 * My answer for an event, as three buttons that show it at once and save behind it (the event's
 * page has the rest: who I'm bringing, answering for others). Tapping my answer again takes it back.
 */
export function RsvpButtons({ nightId, status, className }: { nightId: number; status: RsvpStatus | null; className?: string }) {
  const [shown, show] = useOptimistic(status);
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={className}>
      <div role="group" aria-label="Are you coming?" className="inline-flex rounded-lg border border-line bg-table p-0.5">
        {ANSWERS.map(({ status: s, label, icon: Icon }) => (
          <button
            key={s}
            type="button"
            aria-pressed={shown === s}
            onClick={() =>
              start(async () => {
                const next = shown === s ? null : s;
                show(next);
                const res = await setRsvp(nightId, next);
                setError(res.ok ? null : res.error);
              })
            }
            className={clsx(
              "flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              shown === s ? "bg-felt text-felt-ink shadow-sm" : "text-slate hover:bg-card hover:text-ink",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-meeple-red">
          {error}
        </p>
      )}
    </div>
  );
}
