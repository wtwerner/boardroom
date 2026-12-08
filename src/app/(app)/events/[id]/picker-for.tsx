"use client";

import { type ComponentProps, useState } from "react";
import clsx from "clsx";
import { GamePicker } from "../game-picker";

export type PickerChoice = {
  key: string;
  /** "Everyone going", "Sam's table" */
  label: string;
  going: { memberIds: string[]; others: number };
  /** A table without a game that I can change, so a pick can be what it plays */
  tableId?: number;
};

/**
 * The recommendations for an event with tables: for everyone going, or for the people at one
 * table, since that's who'll play it. Starts with my table when I'm at one.
 */
export function PickerFor({ choices, start, ...picker }: Omit<ComponentProps<typeof GamePicker>, "going"> & { choices: PickerChoice[]; start: string }) {
  const [at, setAt] = useState(start);
  const choice = choices.find((c) => c.key === at) ?? choices[0];
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">For</legend>
        <div className="flex flex-wrap gap-1.5">
          {choices.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={c.key === choice.key}
              onClick={() => setAt(c.key)}
              className={clsx("rounded-full border px-3 py-1.5 text-sm", c.key === choice.key ? "border-ink/80 bg-felt text-felt-ink shadow-token" : "border-line bg-card")}
            >
              {c.label} <span className="tabular opacity-70">{c.going.memberIds.length + c.going.others}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {/* Who's at the table starts the picker's own choices, so a new table starts it fresh */}
      <GamePicker key={choice.key} {...picker} going={choice.going} tableId={choice.tableId} />
    </div>
  );
}
