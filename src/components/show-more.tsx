"use client";

import { type ReactNode, useState } from "react";
import { buttonClass } from "@/components/ui";

/**
 * A list with the first few items shown and the rest a tap away (Discover's cards, Online's rows).
 * Each child is an `<li>`; `listClassName` lays them out. Hiding just one isn't worth the button.
 */
export function ShowMore({ children, first = 4, className, listClassName = "grid gap-3 xl:grid-cols-2" }: { children: ReactNode[]; first?: number; className?: string; listClassName?: string }) {
  const [all, setAll] = useState(false);
  const hidden = children.length - first;
  return (
    <div className={className}>
      <ul className={listClassName}>{all || hidden <= 1 ? children : children.slice(0, first)}</ul>
      {!all && hidden > 1 && (
        <button type="button" onClick={() => setAll(true)} className={buttonClass("secondary", "mt-3 w-full py-1.5 sm:w-auto")}>
          Show {hidden} more
        </button>
      )}
    </div>
  );
}
