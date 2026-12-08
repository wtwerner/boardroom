"use client";

import { type ReactNode, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import clsx from "clsx";

/**
 * A button that opens its contents over the page: a sheet up from the bottom on phones, a dialog
 * in the middle on wider screens. What's inside only renders while it's open, so a form in it
 * starts fresh each time. Escape, the close button or a tap outside it closes it.
 */
export function SheetButton({
  label,
  title,
  className,
  wide = false,
  children,
}: {
  /** What the button says (an icon and words) */
  label: ReactNode;
  /** The sheet's heading */
  title: string;
  className?: string;
  /** Room for a long form, on wide screens */
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        {label}
      </button>
      <Sheet ref={dialog} titleId={titleId} title={title} wide={wide} onClose={() => setOpen(false)}>
        {open && children}
      </Sheet>
    </>
  );
}

/** The sheet itself, for a page that opens it from somewhere other than a SheetButton */
export function Sheet({
  ref,
  title,
  titleId,
  wide = false,
  onClose,
  children,
}: {
  ref: React.Ref<HTMLDialogElement>;
  title: string;
  titleId: string;
  wide?: boolean;
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className={clsx(
        "flex max-h-[90dvh] w-full max-w-none flex-col border-ink/70 bg-card p-0 text-ink shadow-token backdrop:bg-ink/40 not-open:hidden",
        // Phones: up from the bottom
        "mx-0 mt-auto mb-0 rounded-t-2xl border-t transition-transform duration-200 starting:open:translate-y-full",
        // Wider: in the middle
        "sm:m-auto sm:max-h-[calc(100dvh-4rem)] sm:rounded-xl sm:border sm:starting:open:translate-y-4",
        wide ? "sm:w-[min(44rem,calc(100%-2rem))]" : "sm:w-[min(28rem,calc(100%-2rem))]",
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id={titleId} className="font-wide text-lg">
          {title}
        </h2>
        <form method="dialog">
          <button aria-label="Close" className="-mr-1.5 rounded-lg p-1.5 text-slate hover:bg-felt-soft hover:text-ink">
            <X className="size-5" />
          </button>
        </form>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">{children}</div>
    </dialog>
  );
}
