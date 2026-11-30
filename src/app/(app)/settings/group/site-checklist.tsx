import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import clsx from "clsx";
import { SITE_URL } from "@/config";
import { Panel, ProgressBar } from "@/components/ui";
import { CopyLink } from "@/app/calendar/copy-link";
import type { SiteStep, siteProgress } from "@/lib/site-setup";

type Progress = ReturnType<typeof siteProgress>;

/** What each step's link says, for the steps done on the site */
const LINK_TEXT: Partial<Record<SiteStep["key"], string>> = { basics: "Set them below", invite: "Invite people", email: "Open Email", admin: "Choose an admin" };

/**
 * Group settings' checklist for getting a new site running. Open while a step that counts is
 * left; folded away once only optional ones are; gone once everything's done.
 */
export function SiteChecklist({ steps, progress }: { steps: SiteStep[]; progress: Progress }) {
  if (progress.ready && !progress.optionalLeft) return null;
  const list = (
    <ul className="divide-y divide-line">
      {steps.map((s) => (
        <StepRow key={s.key} step={s} />
      ))}
    </ul>
  );
  if (progress.ready) {
    return (
      <Panel className="text-sm">
        <details>
          <summary className="cursor-pointer px-4 py-3 font-medium">
            The site&apos;s ready.{" "}
            <span className="font-normal text-slate">
              {progress.optionalLeft} optional {progress.optionalLeft === 1 ? "step" : "steps"} left
            </span>
          </summary>
          <div className="border-t border-line">{list}</div>
        </details>
      </Panel>
    );
  }
  return (
    <Panel role="region" aria-labelledby="site-checklist" className="overflow-hidden">
      <div className="space-y-2 px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="site-checklist" className="font-wide text-lg">
            Get the site ready
          </h2>
          <span className="tabular text-sm text-slate">
            {progress.done} of {progress.total}
          </span>
        </div>
        <ProgressBar done={progress.done} total={progress.total} label="Getting the site ready" />
      </div>
      <div className="border-t border-line">{list}</div>
    </Panel>
  );
}

function StepRow({ step: s }: { step: SiteStep }) {
  const link = clsx("inline-flex items-center gap-0.5 font-medium text-accent underline-offset-4 hover:underline");
  return (
    <li className="flex gap-3 px-4 py-3">
      <span
        aria-hidden
        className={clsx(
          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
          s.done ? "border-felt bg-felt text-felt-ink" : "border-slate/50 border-dashed",
        )}
      >
        {s.done && <Check className="size-3.5" strokeWidth={3} />}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className={clsx("font-medium", s.done && "text-slate")}>
          {s.title}
          <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
          {s.optional && <span className="ml-1.5 text-xs font-normal text-slate">Optional</span>}
        </p>
        {!s.done && (
          <>
            <p className="mt-0.5 text-slate">{s.detail}</p>
            {s.key === "tick" && SITE_URL && process.env.CRON_SECRET?.trim() && (
              <div className="mt-2 space-y-1">
                <p className="text-xs text-slate">
                  Use a free scheduler like cron-job.org to send a GET request to this address every 5 minutes, with the header{" "}
                  <code className="whitespace-nowrap">Authorization: Bearer &lt;CRON_SECRET&gt;</code>:
                </p>
                <CopyLink url={`${SITE_URL}/api/cron/tick`} label="The address to call" />
              </div>
            )}
            <p className="mt-1.5">
              {s.external ? (
                <a href={s.href} target="_blank" rel="noreferrer" className={link}>
                  See how <ArrowUpRight className="size-3.5" aria-hidden />
                  <span className="sr-only"> (opens the setup guide)</span>
                </a>
              ) : (
                <Link href={s.href} className={link}>
                  {/* Without invite links, a Discord-only group's step just opens People and access */}
                  {s.key === "invite" && !s.href.includes("#") ? "Open People and access" : (LINK_TEXT[s.key] ?? "Open")}
                </Link>
              )}
            </p>
          </>
        )}
        {s.done && s.key === "tick" && <p className="mt-0.5 text-xs text-slate">{s.detail}</p>}
      </div>
    </li>
  );
}
