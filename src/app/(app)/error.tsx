"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Meeple, buttonClass } from "@/components/ui";

/** Something broke while showing a page: say so plainly, and offer to try again */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div role="alert" className="mx-auto max-w-md py-16 text-center">
      <Meeple color="red" className="mx-auto size-12 rotate-90" />
      <h1 className="mt-6 font-display text-3xl">That didn&apos;t load</h1>
      <p className="mt-3 text-slate">Something went wrong showing this page. Trying again usually works; if it keeps happening, tell whoever runs the site.</p>
      <div className="mt-8 flex justify-center gap-3">
        <button type="button" onClick={retry} className={buttonClass("primary")}>
          Try again
        </button>
        <Link href="/" className={buttonClass("secondary")}>
          Home
        </Link>
      </div>
    </div>
  );
}
