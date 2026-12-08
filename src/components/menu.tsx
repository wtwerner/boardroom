"use client";

import { useId, useRef } from "react";
import clsx from "clsx";
import { Ellipsis, type LucideIcon } from "lucide-react";

/**
 * A ⋯ button that opens a short list of actions under it, for the ones a page needs now and then
 * (editing or deleting an event) rather than every visit. The browser's popover closes it on Escape
 * or a click elsewhere; picking an item closes it too.
 */
export function ActionMenu({ label, items, className }: { label: string; items: (MenuItem | false | null | undefined)[]; className?: string }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const shown = items.filter((i): i is MenuItem => Boolean(i));
  if (shown.length === 0) return null;
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={label}
        title={label}
        className={clsx("grid size-9 place-items-center rounded-lg border border-line bg-card text-slate hover:border-ink/40 hover:text-ink", className)}
      >
        <Ellipsis className="size-5" />
      </button>
      <div ref={menu} id={id} popover="auto" className="menu-popover min-w-52 rounded-xl border border-line bg-card p-1 text-ink shadow-lg">
        {shown.map(({ label, icon: Icon, onSelect, danger, disabled }) => (
          <button
            key={label}
            type="button"
            disabled={disabled}
            onClick={() => {
              menu.current?.hidePopover();
              onSelect();
            }}
            className={clsx(
              "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-felt-soft disabled:opacity-50",
              danger && "text-meeple-red",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

export type MenuItem = { label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean };
