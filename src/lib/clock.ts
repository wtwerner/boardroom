/**
 * Times of day as the group says them ("3pm", "from 3pm"), for when people get to a long event
 * and leave. Pure, and safe in the browser: times are "15:00" in the group's time zone.
 */

/** A time of day as people read it: "15:00" is "3pm", "15:30" is "3:30pm" */
export function clockLabel(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

/** When someone's there, in a few words: "3pm to 6pm", "from 3pm", "until 6pm", or null for the whole time */
export function hereLabel(arrives: string | null | undefined, leaves: string | null | undefined) {
  if (arrives && leaves) return `${clockLabel(arrives)} to ${clockLabel(leaves)}`;
  if (arrives) return `from ${clockLabel(arrives)}`;
  if (leaves) return `until ${clockLabel(leaves)}`;
  return null;
}

/**
 * Whether someone who's there only part of the time misses a table's start: it starts before
 * they get there, or after they've gone. Times of day, in the group's time zone.
 */
export function missesStart(start: string, arrives: string | null | undefined, leaves: string | null | undefined): "before" | "after" | null {
  if (arrives && start < arrives) return "before";
  if (leaves && start >= leaves) return "after";
  return null;
}
