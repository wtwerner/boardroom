import Link from "next/link";
import { Meeple, buttonClass } from "@/components/ui";

/** A game, night or person that isn't here (deleted, merged, or a mistyped link), inside the site */
export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <Meeple color={null} className="mx-auto size-12 rotate-90" />
      <h1 className="mt-6 font-display text-3xl">Not on the table</h1>
      <p className="mt-3 text-slate">There&apos;s nothing at this address. It may have been deleted or merged, or the link is wrong.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/" className={buttonClass("primary")}>
          Home
        </Link>
        <Link href="/events" className={buttonClass("secondary")}>
          Events
        </Link>
      </div>
    </div>
  );
}
