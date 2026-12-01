/**
 * Night titles made from the group's template ("{date} Game Night — {game}"): the date as
 * "10/29/26", and the locked-in game or TBD. Pure and safe in client components, so the site's
 * form can fill the name in as the date changes.
 */

/** What {game} says before a game is locked in */
const NO_GAME = "TBD";

/** "2026-10-29" as "10/29/26" */
function titleDate(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d}/${String(y).slice(-2)}`;
}

/** The year-less "10/29" that titles used to be made with, so those still follow their game */
function oldTitleDate(date: string) {
  const [, m, d] = date.split("-").map(Number);
  return `${m}/${d}`;
}

/** A title from the template, for a night on `date` (YYYY-MM-DD) */
export function fillTitle(template: string, date: string, game: string | null = null) {
  return template.replaceAll("{date}", titleDate(date)).replaceAll("{game}", game || NO_GAME).trim().slice(0, 100);
}

/**
 * Whether `title` is one the template would make for that date, whatever game is in it: its
 * game part when it is ("" when the template has no game), null when it was named by hand
 */
export function titleGame(title: string, template: string, date: string): string | null {
  return gameIn(title, template, titleDate(date)) ?? gameIn(title, template, oldTitleDate(date));
}

function gameIn(title: string, template: string, shownDate: string): string | null {
  const [before, ...rest] = template.replaceAll("{date}", shownDate).split("{game}");
  if (!rest.length) return title === before.trim() ? "" : null;
  const after = rest.join("{game}");
  if (title.length <= before.length + after.length || !title.startsWith(before) || !title.endsWith(after)) return null;
  return title.slice(before.length, title.length - after.length).trim() || null;
}

/**
 * The title with the game in it now: a title the template made swaps its game for `game` (TBD
 * when there's none), and one named by hand stays as it is
 */
export function retitle(title: string, template: string, date: string, game: string | null) {
  return titleGame(title, template, date) === null ? title : fillTitle(template, date, game);
}

/** What a poll for this night should call it: its title when it was named by hand, or null for the template's */
export function handTitle(title: string, template: string, date: string) {
  return titleGame(title, template, date) === null ? title : null;
}

/**
 * What a night is called beyond its date and kind, for showing beside a date badge that already
 * says both: the name someone gave it ("Brass all-nighter"), with a date it starts with left off.
 * Null for a title that says no more ("10/29/26 Game Night", or with its game in: the plan shows
 * that), so the page can call it by its kind of night. `date` is null while it's finding one.
 */
export function ownName(title: string, template: string, date: string | null, nightName: string): string | null {
  if (date && titleGame(title, template, date) !== null) return null;
  let rest = title.trim();
  const shown = date ? [titleDate(date), oldTitleDate(date)].find((d) => rest.startsWith(`${d} `)) : undefined;
  if (shown) rest = rest.slice(shown.length);
  rest = rest.replace(/^[\s\-–—·:,]+/, "").trim();
  return rest && rest.toLowerCase() !== nightName.toLowerCase() ? rest : null;
}
