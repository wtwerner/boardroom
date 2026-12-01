import Link from "next/link";
import { Meeple } from "@/components/ui";

/** An address that's no page at all: on the felt, like signing in, since it may be someone signed out */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-felt px-4 text-center text-felt-ink">
      <div className="max-w-sm">
        <Meeple color="yellow" className="mx-auto size-12 rotate-90" />
        <h1 className="mt-6 font-display text-3xl">Not on the table</h1>
        <p className="mt-3 text-felt-ink/75">There&apos;s no page at this address.</p>
        <Link href="/" className="mt-8 inline-flex rounded-lg bg-felt-ink px-4 py-2 font-semibold text-felt shadow-token">
          Go home
        </Link>
      </div>
    </main>
  );
}
