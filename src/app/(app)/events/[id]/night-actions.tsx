"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Ban, CalendarSync, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { Night } from "@/db/enums";
import type { RepeatRule } from "@/lib/repeat";
import { type ActionResult, cancelEvent, deleteNight, findNewDate, reopenEvent, updateNightDetails } from "@/app/actions";
import { buttonClass } from "@/components/ui";
import { ActionMenu } from "@/components/menu";
import { Sheet } from "@/components/sheet";
import { DateInput } from "@/components/date-input";
import { type CalendarSetup, DatePicker, readDates } from "../date-picker";
import { NightForm, type NightSetup } from "../night-form";

/**
 * Edit or delete a night Boardroom runs. One with plays logged stays: they'd only make it again.
 * A night finding its date edits only its name and place, its date being set from its poll.
 */
export function NightActions({
  id,
  initial,
  findingDate,
  canDelete,
  canCancel,
  canFindNewDate,
  calendar,
  staying,
  posted,
  setup,
}: {
  id: number;
  initial: { night: Night; title: string; date: string; time: string; location: string; capacity: number | null; rule: RepeatRule | null; slot: string | null };
  /** Its date isn't set yet; `named` when its name was given by hand, and the day to decide by (YYYY-MM-DD) or "" */
  findingDate: { named: boolean; decideBy: string } | null;
  canDelete: boolean;
  /** It has a date and hasn't started, so it can be canceled (and reopened later) */
  canCancel: boolean;
  /** It's still coming up, so it can go back to a poll for another date */
  canFindNewDate: boolean;
  /** For picking the dates to offer instead */
  calendar: CalendarSetup | null;
  /** The other dates on the poll it was picked from, as they'll stay on it: "Sun, Nov 8, 7:30 PM · 3 can make it" */
  staying: string[];
  /** It has a post in Discord, which goes too */
  posted: boolean;
  setup: NightSetup;
}) {
  const [open, setOpen] = useState<"edit" | "date" | null>(null);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const show = (form: "edit" | "date") => {
    setOpen(form);
    sheet.current?.showModal();
  };
  const done = () => sheet.current?.close();

  return (
    <>
      <ActionMenu
        label="Change this event"
        items={[
          { label: findingDate ? "Edit name and place" : "Edit", icon: Pencil, onSelect: () => show("edit") },
          canFindNewDate && calendar && { label: "Find a new date", icon: CalendarSync, onSelect: () => show("date") },
          canCancel && {
            label: "Cancel event",
            icon: Ban,
            disabled: pending,
            onSelect: () => {
              if (confirm(`Cancel ${initial.title}? Everyone who's going or a maybe is told. Their answers are kept, so you can reopen it.`))
                start(async () => {
                  const res = await cancelEvent(id);
                  setFailed(res.ok ? null : res.error);
                });
            },
          },
          canDelete && {
            label: "Delete",
            icon: Trash2,
            danger: true,
            disabled: pending,
            onSelect: () => {
              const also = posted ? ", the games planned for it, and its post in Discord" : ", and the games planned for it";
              // A repeating event's next one is made from it, so deleting it ends the repeats; canceling skips one
              const repeats = initial.rule ? " It repeats, and deleting it stops that: to skip this one, cancel it instead." : "";
              if (confirm(`Delete ${initial.title}${also}?${repeats}`)) start(async () => void (await deleteNight(id)));
            },
          },
        ]}
      />
      {failed && (
        <span role="alert" className="self-center text-sm text-meeple-red">
          {failed}
        </span>
      )}
      <Sheet ref={sheet} titleId={titleId} title={open === "date" ? "Find a new date" : "Edit event"} wide={open === "date"} onClose={() => setOpen(null)}>
        {open === "edit" && findingDate && <DetailsForm id={id} title={findingDate.named ? initial.title : ""} location={initial.location} decideBy={findingDate.decideBy} onDone={done} />}
        {open === "edit" && !findingDate && <NightForm id={id} initial={initial} onDone={done} setup={setup} />}
        {open === "date" && calendar && (
          <NewDateForm id={id} title={initial.title} night={initial.night} day={initial.date} time={initial.time} calendar={calendar} staying={staying} posted={posted} onDone={done} />
        )}
      </Sheet>
    </>
  );
}

/** For a canceled event that hasn't been and gone: back on, with everyone's answers as they were */
export function ReopenEvent({ id }: { id: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={pending} onClick={() => start(async () => setResult(await reopenEvent(id)))} className={buttonClass("secondary", "px-2.5 py-1.5 text-xs")}>
        <RotateCcw className="size-3.5" /> {pending ? "Reopening…" : "Reopen"}
      </button>
      {result && !result.ok && (
        <span role="alert" className="text-xs text-meeple-red">
          {result.error}
        </span>
      )}
    </span>
  );
}

/** A night finding its date: its name, or none for the template's once it has a date, and its place */
function DetailsForm({ id, title, location, decideBy, onDone }: { id: number; title: string; location: string; decideBy: string; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => {
          const res = await updateNightDetails(id, { title: String(f.get("title") ?? ""), location: String(f.get("location") ?? "") || null, decideBy: String(f.get("decideBy") ?? "") });
          if (!res.ok) setError(res.error ?? null);
          else onDone();
        });
      }}
    >
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Name</span>
        <input name="title" maxLength={100} defaultValue={title} placeholder="Leave it empty to name it with its date" className={field} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Where</span>
        <input name="location" maxLength={200} defaultValue={location} placeholder="Sam's place" className={field} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Decide by</span>
        <DateInput name="decideBy" defaultValue={decideBy} className={field} />
        <span className="mt-1 block text-xs text-slate">Optional. Whoever started it gets a ping in its thread that day to pick one.</span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-meeple-red">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button className={buttonClass("primary")} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className={buttonClass("ghost")}>
          Cancel
        </button>
      </div>
    </form>
  );
}

const field = "w-full rounded-md border border-line bg-table px-2.5 py-1.5 text-sm";

/** The night goes back to finding a date: its date stays on offer as fallen through, a few more go on, and everything else stays */
function NewDateForm({
  id,
  title,
  night,
  day,
  time,
  calendar,
  staying,
  posted,
  onDone,
}: {
  id: number;
  title: string;
  night: Night;
  /** Its date that fell through (YYYY-MM-DD), and its time (HH:MM), the new dates' to start with */
  day: string;
  time: string;
  calendar: CalendarSetup;
  staying: string[];
  posted: boolean;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const dates = readDates(new FormData(e.currentTarget));
        start(async () => {
          const res = await findNewDate(id, dates);
          if (!res.ok) setError(res.error);
          else onDone();
        });
      }}
    >
      <p className="text-sm text-slate">
        {title} goes back to finding a date, and everyone says which work.{posted ? " Its post in Discord shows the dates on offer again." : ""} Everyone&apos;s answers are
        kept, and so are {night === "casual" ? "the games people are bringing" : "the games proposed for it"}.
      </p>
      {staying.length > 0 && (
        <div className="text-sm">
          <p className="mb-1 font-medium">Still on offer, with their answers</p>
          <ul className="space-y-0.5 text-slate">
            {staying.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}
      <DatePicker legend={staying.length ? "More dates to offer (or none)" : "Dates to offer"} setup={calendar} time={time} offered={[day]} />
      {error && (
        <p role="alert" className="text-sm text-meeple-red">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button className={buttonClass("primary")} disabled={pending}>
          {pending ? "Moving…" : "Find a new date"}
        </button>
        <button type="button" onClick={onDone} className={buttonClass("ghost")}>
          Cancel
        </button>
      </div>
    </form>
  );
}
