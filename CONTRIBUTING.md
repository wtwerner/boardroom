# Contributing

Thanks for helping. Boardroom is a small app run by groups for themselves, so changes should keep it simple to run and right for groups that aren't set up like the one it started with.

## Getting started

```sh
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm seed:dev     # a fake group (Sam, Alex, Jordan, Casey) with about 40 plays
pnpm dev
```

Locally, the sign-in page has **Sign in as…** buttons for the seeded members. Before seeding, with nobody in the database, it opens on setting up a new site instead (no code needed). That shortcut only exists under `pnpm dev` with a local `file:` database; production builds strip it out, except on a demo (`DEMO=on`, see [The demo](docs/how-it-works.md#the-demo)), where it signs in as the seeded members and no one else. Sam is the seeded group's admin, for **Settings → Group settings**. Add `CASUAL_NIGHT=on` to `.env.local` and run `pnpm seed:dev` again to see the casual night's side of the site with plays and an event (seeding clears Group settings back to `.env.local`).

Open the dev server at the address in `BETTER_AUTH_URL` (`localhost` in `.env.example`). To try it on a phone, start it with the computer's address on your network, `BETTER_AUTH_URL=http://192.168.1.20:3000 pnpm dev`, and open that: at any other address the buttons don't work, links point to the wrong place, and passwords are refused.

Read [docs/how-it-works.md](docs/how-it-works.md) before changing scoring, sync or votes. It's how the product works, where the data comes from, and where the code lives.

### Testing against a Discord server of your own

Make a Discord application of your own ([docs/discord-setup.md](docs/discord-setup.md)), add it to a server you own, and put its variables in `.env.discord` (gitignored). Point that file at a separate database, `DATABASE_URL=file:discord-test.db`, so the seeded group in `local.db` stays as it is.

```sh
DATABASE_URL=file:discord-test.db pnpm db:migrate   # once
pnpm dev:discord                                    # instead of pnpm dev
pnpm sync:discord                                   # the same sync as the nightly cron
```

`scripts/with-env.mjs` loads `.env.discord` for these. Variables already set win over the file, so a secret manager can fill them in instead (`op run --env-file=.env.discord -- pnpm dev:discord` with 1Password, say).

Nights' buttons and `/event` need Discord to reach your machine: give the test application its own Interactions Endpoint URL through a tunnel ([Testing it locally](docs/discord-setup.md#testing-it-locally)). The pure parts (`src/lib/interactions.ts`, `when.ts`, `night-message.ts`, `poll-message.ts`, `discord-commands.ts`) have tests that run without Discord.

## Before you open a pull request

- `pnpm typecheck && pnpm test && pnpm lint`. CI runs the same.
- Describe what changes for a group using the site, in plain words, and why. Commit subjects work the same way: what changed for the group, with the reason in the body. American spelling.

## Where code goes

- Mutations go in `src/app/actions.ts` and start with a check. (What someone who isn't signed in can do, like joining from an invite, is in `src/app/sign-in/actions.ts`, and goes by a link's token or the setup code.) Each kind of night has its own events, plays and group list, and a casual account sees only the casual night (`seesNight` in `src/lib/session.ts`); everything else is everyone's. So: an action on a night starts with `requireNight(…)`; one on your own things with `requireUser()`; making or running events, and housekeeping that changes things for everyone (other people's plays, merging players, fixing names), with `requireMember()`. A new action gets a row in `capabilities` (`src/lib/access.ts`, the table admins see on People and access); `access.test.ts` fails until it has one that matches its check. Pages are everyone's: they show the nights someone sees (`nightsFor`) and leave out the core group's for a casual account, never naming it. See [Casual accounts](docs/how-it-works.md#casual-accounts), and check a change with **See it as a casual night player** on Settings.
- A query that means "the group" (the shelf, opinions, rankings, People) counts only the members, with `inCrowd` from `src/lib/queries.ts`; pass the night where a casual night's planning should count casual players too.
- Pure logic goes in `src/lib` with a test next to it (`*.test.ts`, Vitest).
- Anything a group would set differently (names, the time zone, the weight the rankings split at, limits) comes from `src/config.ts`, never a literal. Name a night with `NIGHT_NAMES` and a ranking list with `TIER_LABEL`, never "core", "casual", "heavy" or "light" in text people read; `inSentence` from `src/lib/text.ts` lowercases a name mid-sentence. A new setting goes in `src/lib/settings.ts`, `applySettings` in `src/config.ts`, its section's form in `src/app/(app)/settings/group/group-forms.tsx` (with the key in that form's `saved` list, so the save bar knows it), and the settings table in the README. Secrets and things set once with the site (the Discord application, the database) stay environment variables, in `.env.example`. The exception is the mail server, which admins set on Group settings: its password is sealed with `BETTER_AUTH_SECRET` (`src/lib/mail-server.ts`) and kept out of `SETTINGS`, so it never reaches a page.
- Config values are live bindings that `loadSettings()` fills in: read them where they're used, never into a constant at the top of a module. A new page, route or script awaits `loadSettings()` (or `requireUser()`, which does it) before reading one.
- Mutations that change the group's settings start with `requireAdmin()` instead.
- Casual-night UI and copy only show when `CASUAL_NIGHT` is on, so the site reads right for a group with one kind of night.
- The same goes for Discord: text that mentions it only shows when the site has it (`DISCORD_BOT`, `DISCORD_SIGN_IN`, or `postsNights` and `canPostToDiscord` for what's posted). Anything people are told in Discord about an event, people it doesn't reach are emailed (`src/lib/event-email.ts`, from the same place), and a DM that doesn't go through falls back to email. A route people open signed out goes in `src/proxy.ts`'s matcher.
- `src/config.ts` is server only. Client components get its values as props.
- When a number, score or vote rule changes, update the site's How it works page (`src/app/(app)/about/page.tsx`) and [docs/how-it-works.md](docs/how-it-works.md).
- Tests and docs use the Sam/Alex/Jordan/Casey fixtures and made-up ids like `10000000000000000N`, never real people's names or Discord ids.

## Database migrations

1. Edit `src/db/schema.ts`, then `pnpm db:generate`.
2. If existing rows need values, append the backfill to the generated SQL file: end the `ALTER TABLE ...;` with `--> statement-breakpoint` and put the `UPDATE ...;` on the next line. Otherwise don't edit generated migrations.
3. Apply it locally: `pnpm db:migrate` (and `DATABASE_URL=file:discord-test.db pnpm db:migrate` if you have that database). If the running dev server errors on the new column, `touch next.config.ts` restarts it.
4. Keep changes additive: a nullable column, or one with a default or a backfill. Every group's production build applies new migrations before the new code goes live (`scripts/migrate-on-build.mjs`), so the old code is still serving against the new schema for a minute.

One-off data fixes (not schema changes) go in `scripts/` as a tsx script with an npm script (`tsx --conditions=react-server ...`). Load `.env.local` with `process.loadEnvFile` so variables already set win, which lets the same script run against production: `node scripts/with-env.mjs .env.production pnpm <script>`. Make them idempotent, and print what they changed.

## Good to know

- Scripts that import app code need `--conditions=react-server` (for `server-only`).
- After changing how a post in Discord looks, `pnpm refresh:posts` edits the ones already up, so they don't wait for their night's next change. `pnpm refresh:logs` does the same for the log posts of plays from the last 30 days. Edits notify no one, but either script posts what's missing (a post someone deleted goes up again, with its ping if its night was never announced), so run it with `--dry-run` first: that lists anything it would post or delete, and changes nothing.
- The README's clips and screenshots come from `pnpm clips` (or `pnpm clips shelf home` for some), with `pnpm dev` running on the local database and `CASUAL_NIGHT=on` in `.env.local`: it reseeds that database before each one, takes it in light and dark with Chrome, and writes them to `docs/assets/clips` and `docs/assets/screenshots`. Screenshots show the demo's group, with tables, wins and a game day. Clips need ffmpeg and gifski (`brew install ffmpeg gifski`). After a change to a page the README shows, take it again; if a step can't find what it looks for, its steps in `scripts/record-clips.ts` need the page's new labels.
- Missing Tailwind classes after editing `@theme` in `globals.css` mean Turbopack's cache is stale: `rm -rf .next/dev`.
- This is Next.js 16 with Cache Components; some APIs differ from older versions. The docs that match the installed version are in `node_modules/next/dist/docs/`.

## Ideas to pick up

- **One ranking list** as a setting, for groups that don't want heavy and light games kept apart.
