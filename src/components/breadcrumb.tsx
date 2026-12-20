"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useSyncExternalStore } from "react";
import clsx from "clsx";
import { backTo } from "@/lib/back-to";

/** Where the list is in this tab's history, if the browser says (the Navigation API) */
function find(path: string) {
  if (typeof window === "undefined" || !window.navigation?.currentEntry) return null;
  return backTo(
    window.navigation.entries().map((e) => e.url),
    window.navigation.currentEntry.index,
    path,
  );
}

function subscribe(changed: () => void) {
  const nav = typeof window === "undefined" ? undefined : window.navigation;
  nav?.addEventListener("currententrychange", changed);
  return () => nav?.removeEventListener("currententrychange", changed);
}

/**
 * A page's way back up to its list (a game's to the shelf, a person's to People): to the list as
 * it was left, filters and all. When the list is the page just before, it goes back to it, so
 * the list is where it was scrolled to as well. Without a visit to the list, its plain address.
 */
export function Breadcrumb({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const to = useSyncExternalStore(
    subscribe,
    () => find(href)?.href ?? href,
    () => href,
  );
  return (
    <Link
      href={to}
      onNavigate={(e) => {
        if (find(href)?.previous) {
          e.preventDefault();
          router.back();
        }
      }}
      className={clsx("inline-flex items-center gap-1 text-sm font-medium text-accent underline-offset-4 hover:underline", className)}
    >
      {children}
    </Link>
  );
}
