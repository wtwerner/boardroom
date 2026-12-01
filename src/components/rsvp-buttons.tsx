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
 * Going, maybe or can't, as one control with the answer lit. Tapping the lit one again takes it
 * back (`onChange(null)`). `wide` fills the width on phones.
 */
export function AnswerChoice({ value, onChange, disabled, wide = false }: { value: RsvpStatus | null; onChange: (status: RsvpStatus | null) => void; disabled?: boolean; wide?: boolean }) {
  return (
    <div role="group" aria-label="Are you coming?" className={clsx("inline-flex rounded-lg border border-line bg-table p-0.5", wide && "max-sm:flex max-sm:w-full")}>
      {ANSWERS.map(({ status, label, icon: Icon }) => (
        <button
          key={status}
          type="button"
          disabled={disabled}
          aria-pressed={value === status}
          onClick={() => onChange(value === status ? null : status)}
          className={clsx(
            "flex items-center justify-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            wide && "max-sm:flex-1",
            value === status ? "bg-felt text-felt-ink shadow-sm" : "text-slate hover:bg-card hover:text-ink",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * My answer for an event, shown at once and saved behind it (the event's page has the rest: who
 * I'm bringing, answering for others)
 */
export function RsvpButtons({ nightId, status, className }: { nightId: number; status: RsvpStatus | null; className?: string }) {
  const [shown, show] = useOptimistic(status);
  const [, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={className}>
      <AnswerChoice
        value={shown}
        onChange={(next) =>
          start(async () => {
            show(next);
            const res = await setRsvp(nightId, next);
            setError(res.ok ? null : res.error);
          })
        }
      />
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-meeple-red">
          {error}
        </p>
      )}
    </div>
  );
}
