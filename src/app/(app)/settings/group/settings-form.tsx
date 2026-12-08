"use client";

import { type ComponentProps, type SubmitEvent, type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { type GroupSettingsResult, saveGroupSettings } from "@/app/actions";
import { buttonClass } from "@/components/ui";

export const input = "w-full rounded-lg border border-line bg-table px-3 py-2 text-sm aria-[invalid=true]:border-meeple-red";

type Errors = Partial<Record<string, string>>;

const FormContext = createContext<{ errors: Errors; changed: () => void }>({ errors: {}, changed: () => {} });

/** For a field that changes the form's values without an input event of its own (a button that fills one in) */
export const useFormChanged = () => useContext(FormContext).changed;

/** Everything the form would send, to tell whether it's changed since it was saved */
function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form).entries()].filter(([, v]) => typeof v === "string"));
}

/** Forms on the page with changes not saved yet */
const unsaved = new Set<HTMLFormElement>();

/**
 * What would take someone off Settings without saving: a link to another page, or anything marked
 * `data-leaves` (Start preview, Sign out). Other forms save in place, and closing the tab is
 * beforeunload's.
 */
function guardLeaving(e: Event) {
  if (!unsaved.size) return;
  const el = e.target as Element | null;
  if (e.type === "submit") {
    if (!el?.matches?.("[data-leaves]")) return;
  } else if (!el?.closest?.("[data-leaves]")) {
    const link = el?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!link || link.target === "_blank") return;
    const to = new URL(link.href, window.location.href);
    // Another section of this page is fine
    if (to.origin === window.location.origin && to.pathname === window.location.pathname) return;
  }
  if (!window.confirm("You have changes that aren't saved. Leave without saving?")) {
    e.preventDefault();
    e.stopPropagation();
  }
}

/**
 * One section of Group settings, saved on its own: only its fields are sent, and the rest keep
 * their values. The save bar shows once something's changed, with a way back to what's saved.
 * `saved` is what's saved for these fields: when it changes (after a save), they start over from it.
 */
export function SettingsForm({ saved, readOnly, children }: { saved: unknown; readOnly: boolean; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const initial = useRef("");
  const [result, setResult] = useState<GroupSettingsResult | null>(null);
  const [dirty, setDirty] = useState(false);
  const [resets, setResets] = useState(0);
  const [pending, start] = useTransition();
  const version = `${JSON.stringify(saved)}:${resets}`;

  // What the fields hold once they've (re)started from the saved values
  useEffect(() => {
    if (form.current) initial.current = snapshot(form.current);
  }, [version]);

  useEffect(() => {
    const el = form.current;
    if (!dirty || !el) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    if (!unsaved.size) {
      // Capturing, so it's asked before a link's own click handler navigates
      document.addEventListener("click", guardLeaving, true);
      document.addEventListener("submit", guardLeaving, true);
    }
    unsaved.add(el);
    return () => {
      window.removeEventListener("beforeunload", warn);
      unsaved.delete(el);
      if (!unsaved.size) {
        document.removeEventListener("click", guardLeaving, true);
        document.removeEventListener("submit", guardLeaving, true);
      }
    };
  }, [dirty]);

  // After React has put the change in place (a toggle's hidden field, a field that appears)
  const changed = useCallback(() => {
    setTimeout(() => {
      if (!form.current) return;
      const now = snapshot(form.current) !== initial.current;
      setDirty(now);
      if (now) setResult((r) => (r?.ok ? null : r));
    }, 0);
  }, []);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    // Sent by hand rather than as the form's action, which would clear what was typed when a value needs fixing
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => {
      const r = await saveGroupSettings(null, data);
      setResult(r);
      if (r.ok) {
        // What's on the form now is what's saved. When a saved value changed, the fields start over
        // from it and this is taken again; when the server kept what was there, this is it
        if (form.current) initial.current = snapshot(form.current);
        setDirty(false);
      }
      else if ("fields" in r) {
        const first = Object.keys(r.fields)[0];
        if (first) requestAnimationFrame(() => document.getElementById(first)?.focus());
      }
    });
  }

  function reset() {
    setResets((n) => n + 1);
    setDirty(false);
    setResult(null);
  }

  const errors = result && !result.ok && "fields" in result ? result.fields : {};
  return (
    <form ref={form} onSubmit={submit} onInput={changed} onChange={changed} className="space-y-6">
      <FormContext value={{ errors, changed }}>
        {/* Locked while saving, so nothing typed meanwhile is lost when the fields start over */}
        <fieldset key={version} disabled={readOnly || pending} className="min-w-0 space-y-6">
          {children}
        </fieldset>
      </FormContext>
      {!readOnly && (dirty || result) && (
        <div
          className={clsx(
            "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3",
            dirty ? "sticky bottom-24 z-10 border-ink/30 bg-card shadow-token md:bottom-4" : "border-line bg-card",
          )}
        >
          <p role="status" className={clsx("mr-auto text-sm", result && !result.ok ? "text-meeple-red" : "text-slate")}>
            {result ? (result.ok ? result.message : result.error) : "Unsaved changes"}
          </p>
          {dirty && (
            <>
              <button type="button" onClick={reset} disabled={pending} className={buttonClass("ghost")}>
                Discard
              </button>
              <button disabled={pending} className={buttonClass("primary")}>
                {pending ? "Saving…" : "Save changes"}
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}

/** A labeled field, with its hint until there's an error to show instead */
export function Field({ label, hint, id, error, children }: { label: string; hint?: ReactNode; id: string; error?: string; children: ReactNode }) {
  const fromForm = useContext(FormContext).errors[id];
  const shown = error ?? fromForm;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {children}
      {shown ? (
        <p id={`${id}-note`} className="text-sm text-meeple-red">
          {shown}
        </p>
      ) : (
        hint && (
          <div id={`${id}-note`} className="text-sm text-slate">
            {hint}
          </div>
        )
      )}
    </div>
  );
}

/** A Field's input: named for its setting, pointing at its hint, and marked when it needs fixing */
export function Input({ id, className, ...props }: ComponentProps<"input"> & { id: string }) {
  const invalid = Boolean(useContext(FormContext).errors[id]) || undefined;
  return <input id={id} name={id} aria-describedby={`${id}-note`} aria-invalid={invalid} className={clsx(input, className)} {...props} />;
}

export function Select({ id, className, ...props }: ComponentProps<"select"> & { id: string }) {
  const invalid = Boolean(useContext(FormContext).errors[id]) || undefined;
  return <select id={id} name={id} aria-describedby={`${id}-note`} aria-invalid={invalid} className={clsx(input, className)} {...props} />;
}

/** A checkbox that always sends a value, so turning it off is saved too */
export function Toggle({ name, checked, onChange, label, children }: { name: string; checked: boolean; onChange: (v: boolean) => void; label: string; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="hidden" name={name} value={checked ? "on" : "off"} />
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--felt)]" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-sm text-slate">{children}</span>
      </span>
    </label>
  );
}

/** Part of a SettingsForm: a subheading and a line on what it's for (when it needs them), and its fields in a panel */
export function Group({ title, intro, children }: { title?: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      {title && <h4 className="mb-1 text-base font-semibold">{title}</h4>}
      {intro && <p className="mb-3 text-sm text-slate">{intro}</p>}
      <div className={clsx("space-y-4 rounded-xl border border-line bg-card p-4", title && !intro && "mt-2")}>{children}</div>
    </div>
  );
}
