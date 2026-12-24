"use client";

import { useSearchParams } from "next/navigation";
import { CopyLink } from "@/app/calendar/copy-link";
import type { SignInRefusal } from "@/lib/sign-in-refusal";
import { SignInButton } from "./sign-in-button";

const MESSAGES: Record<SignInRefusal | "access_denied" | "account_not_linked" | "account_already_linked_to_different_user" | "state_mismatch", string> = {
  not_in_server: "That Discord account isn't in the group's server. Ask someone in the group for an invite, then try again.",
  missing_role: "Couldn't sign you in.",
  passwords_off: "This site doesn't use passwords. Sign in with Discord.",
  access_denied: "Sign-in was canceled in Discord.",
  account_not_linked: "There's already an account here with that email. Sign in with your password, then connect Discord on Settings.",
  account_already_linked_to_different_user: "That Discord account is already connected to another account here.",
  // Most often a phone: the page was opened from a link in Discord, so it's in Discord's own browser,
  // and the Discord app sent them back to another one, without the cookie sign-in started with
  state_mismatch: "Sign-in has to finish in the browser it started in. If you opened this page from a link in Discord, copy this link into Safari or Chrome and sign in there.",
};

/** Why the last attempt failed, in words. Failed attempts come back as ?error=<code> */
function useProblem() {
  const error = useSearchParams().get("error");
  if (!error) return null;
  return {
    message: Object.hasOwn(MESSAGES, error) ? MESSAGES[error as keyof typeof MESSAGES] : "Sign-in didn't finish.",
    // Someone stuck in Discord's own browser can't easily get to the address bar, so it's here to copy
    otherBrowser: error === "state_mismatch",
  };
}

/** `signInUrl` is this page's address, for someone who has to finish in another browser */
export function SignInError({ signInUrl }: { signInUrl: string }) {
  const problem = useProblem();
  return (
    problem && (
      <div role="alert" className="mb-4 space-y-2 rounded-lg bg-black/20 px-3 py-2 text-sm">
        <p>{problem.message}</p>
        {problem.otherBrowser && <CopyLink url={signInUrl} label="This page's link" />}
      </div>
    )
  );
}

/** Discord's sign-in button, with why the last attempt failed above it */
export function SignInOrRetry({ signInUrl }: { signInUrl: string }) {
  const problem = useProblem();
  return (
    <>
      <SignInError signInUrl={signInUrl} />
      <SignInButton label={problem ? "Try again with Discord" : undefined} />
    </>
  );
}
