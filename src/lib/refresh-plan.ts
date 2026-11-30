/**
 * What `pnpm refresh:posts` and `pnpm refresh:logs` would do to a post, for their `--dry-run`:
 * everything they'd post anew or delete rather than edit, since edits notify no one and new
 * posts can. Each mirrors the choices its sync makes (syncNightPost and syncThreadCopy in
 * night-post.ts, syncAnnouncement in announce-post.ts, refreshLogPost and syncLogCopy in
 * log-post.ts), so a change to one of those changes its plan here too. Empty means edits only.
 */

/** Where a message the post keeps in step with stands: up, deleted by someone, or never posted */
export type Found = "found" | "deleted" | "none";

export type NightPostState = {
  /** The night changed kind, so its post moves to the other kind's channel */
  movesKind: boolean;
  /** The post itself is still up */
  postFound: boolean;
  /** Still to come and not called off */
  live: boolean;
  /** Its thread's copy of the post; a forum post is its own thread and has none */
  threadCopy: Found | "forum" | "no thread";
  announcement: Found;
  /**
   * Where nights are announced: a chat channel apart from the post's, the post's own channel
   * (which needs no announcement), or nowhere
   */
  announceIn: "elsewhere" | "post's channel" | "nowhere";
  /** A new post of this night pings whoever the group set (none while it's finding its date) */
  pings: boolean;
};

export function nightPostPlan(s: NightPostState): string[] {
  const elsewhere = s.announceIn === "elsewhere";
  if (s.postFound && !s.movesKind) {
    const plan: string[] = [];
    if (s.threadCopy === "deleted" || s.threadCopy === "none") plan.push("posts a copy of the post in its thread");
    if (s.announcement !== "found" && s.live && elsewhere) plan.push(`posts its announcement${s.announcement === "deleted" ? " again" : ""} (no ping)`);
    return plan;
  }
  const moved = "deletes its post, thread and announcement";
  if (!s.live) return s.movesKind ? [`${moved} (it changed kind, and it's over)`] : [];
  const plan = [s.movesKind ? `${moved}, and posts them again in the other kind's channels` : "posts it again with a new thread (the post was deleted)"];
  // The ping goes on the announcement when there's a chat channel apart from the post's, and on
  // the post when there's none. A night that had an announcement was announced already: no ping
  if (s.announceIn === "nowhere" && s.pings) plan.push("the new post pings");
  if (elsewhere && (s.movesKind || s.announcement !== "found")) {
    const first = s.movesKind || s.announcement === "none";
    plan.push(`posts its announcement${s.announcement === "deleted" && !s.movesKind ? " again" : ""}${first && s.pings ? ", with its ping" : " (no ping)"}`);
  }
  return plan;
}

export type LogPostState = {
  /** The app's posts for the night's plays; more than one become the newest */
  posts: number;
  /** The newest of them is still up */
  newestFound: boolean;
  /** The night's thread's copy of the log, when the night has a thread */
  threadCopy: Found | "no thread";
};

export function logPostPlan(s: LogPostState): string[] {
  if (!s.newestFound) return ["can't update it: the post was deleted (nothing is posted)"];
  const plan: string[] = [];
  if (s.posts > 1) plan.push(`merges ${s.posts} posts into the newest and deletes the other ${s.posts - 1}`);
  if (s.threadCopy === "deleted" || s.threadCopy === "none") plan.push("posts a copy of the log in the night's thread");
  return plan;
}
