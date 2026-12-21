# Boardroom

A private site for a board game group that plays together regularly. It keeps the group's play history, what everyone thinks of each game, and one shelf built from everyone's BoardGameGeek collections, and it plans each game night: who's coming, what to play, and what to read or watch first. People join from an invite link, and with a mail server it emails them about events. If the group is on Discord, events and plays go to and from its server too. Each group runs its own copy, on the free tiers of Vercel and Turso.

**[Try the demo](https://try-boardroom.vercel.app)**, with a made-up group you can sign in as. Play around: it all resets every night.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/home-dark.jpg">
  <img alt="Home: what's waiting on you (finishing setup, reading up on the locked-in game, picking a table for game day), the event happening now and the two after it, a date being picked, last time's games, the year so far, games new on the shelf, what people want to play, the group's favorites and the most played games" src="docs/assets/screenshots/home.jpg">
</picture>

Next.js 16 · React 19 · TypeScript · Tailwind 4 · Drizzle + SQLite (Turso) · Better Auth (invites and passwords, or Discord)

## What it does

- **Getting set up.** Your first sign-in lands on one page with every step: check the name the group sees, find yourself in past plays, rate and rank the games you've played, and add your BGG collection and Board Game Arena name. Home shows your next step until you're done.
- **Invites.** Make a link and send it however the group talks: one for the whole chat, or one for someone in past plays, who gets their history with it.
- **Play log.** Tap each game on the event's page as it's played, and everyone at the table sees the log fill in. The morning after, whoever made the event is asked to log it if nobody has. With Discord, the night's games go up as one post in the plays channel, and plays people write there by hand are imported, back to the channel's first message.
- **Ratings and rankings.** Rate games with a tap, and rank the ones you've played with quick "this or that?" questions. Heavy and light games are ranked separately, so a party game never has to beat a long strategy game. The group's favorites come from everyone's lists.
- **Shelf.** Everyone's collections in one place, each game once whatever the edition. Filter by player count, time, weight, votes and more, or pick who's playing to put first what they'd enjoy most together. Games new on the shelf are marked, and any search can be saved or shared as a link.
- **Events.** Make an event and everyone hears about it, says if they're coming, and is reminded a few hours before. Moves, cancellations and seats that open up are emailed, with the event attached for calendars, and anyone can subscribe their calendar to the events they're going to.
- **Events in Discord, if you use it.** Make an event on the site or with `/event new`, and it's posted to the events channel with its own thread. People answer with the post's buttons or on the site, for themselves or for someone who isn't in Discord yet, and a change in either place updates the other.
- **Finding a date.** Offer a few dates on Events or with `/event poll`. Everyone says *Works*, *If I have to* or *Can't* for each, it shows which date's best, and setting one turns the poll into the event, with everyone down as they answered.
- **Planning a night.** Start from who's coming and get the shelf scored for that table: what they love, what they want to play, what hasn't been played in a while, and what suits the player count. Propose games, vote, lock one in, and the rules and teach videos are linked for prep.
- **Repeating events.** Every week, every 2 weeks, once a month, or a custom rule like a calendar app's. Each next one is made, posted and emailed once the last is over, and dates ahead can be skipped or moved one at a time.
- **Tables, for bigger events.** When more people are coming than one game seats, or for a day of games, an event can have tables, each with a game, a start time and seats. People sit where they want, wait for a seat at a full table, and can't be at two tables at once. A table without a game gets recommendations for whoever's sitting there.
- **Discover.** Games nobody owns, scored against everyone's taste, for the group or just for you, with new and upcoming crowdfunded games.
- **A casual night too, if you have one.** A second, lighter night with guests, with its own recommendations and channels. Instead of voting on a game, people say what they're bringing, or ask whoever owns one to bring it. Casual regulars can have accounts that only see that night.
- **Online.** Which of your games are on Board Game Arena, and who's up for playing them there.
- **Stats.** The group's numbers for all time or any year: plays by month, records like the most weeks in a row, the games played most, who comes, and who wins against even odds if the group tracks it.

[docs/how-it-works.md](docs/how-it-works.md) covers all of it in detail, and the site's own *How it works* page explains every number to members.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/clips/ranking-dark.gif">
  <img alt="Ranking: answering 'Which would you rather play?' a few times, each heavy game slotting into your list with its place in the group's list beside it" src="docs/assets/clips/ranking-light.gif">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/clips/plan-dark.gif">
  <img alt="Planning an event: adding someone to who's coming re-scores the recommendations, switching to light games puts a new one on top, and proposing it marks it proposed" src="docs/assets/clips/plan-light.gif">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/clips/shelf-dark.gif">
  <img alt="Shelf: ticking Alex, Jordan and Casey under Playing with puts their own games first, in order of what they'd enjoy most together, with the games only others own under them" src="docs/assets/clips/shelf-light.gif">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/clips/night-dark.gif">
  <img alt="On the night: tapping the locked-in game logs it as the night's second game, and a tap on a face rates it" src="docs/assets/clips/night-light.gif">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/event-dark.png">
  <img alt="An event's page: it repeats every week on Friday, the game the group locked in with its rules and videos, the other games proposed, and who's coming" src="docs/assets/screenshots/event.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/series-dark.png">
  <img alt="A repeating event's next dates: one skipped, one that's already an event, and one moved to a Saturday afternoon, each with Undo, Move or Skip" src="docs/assets/screenshots/series.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/events-dark.png">
  <img alt="Events: the night happening now, a night still picking its date with everyone's answers, what's coming up, and a month's calendar beside them with the events and a skipped week" src="docs/assets/screenshots/events.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/tables-dark.png">
  <img alt="A game day with three tables: two at 1pm, greyed out because you arrive at 3, one teaching Cascadia, and a 4pm table whose game is still to be decided, with who's going and when they get there" src="docs/assets/screenshots/tables.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/casual-event-dark.png">
  <img alt="A casual night's page: the games people are bringing, with one owner asked to bring theirs, and who's coming" src="docs/assets/screenshots/casual-event.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/stats-dark.png">
  <img alt="Stats: who comes, as a table of events by kind of night with plays, games, event streak and most played, and who wins, each person's wins against even odds" src="docs/assets/screenshots/stats.png">
</picture>

## What you need

| | | |
| --- | --- | --- |
| **[Vercel](https://vercel.com)** | Hosting and the nightly sync. The Hobby plan is enough | Free |
| **[Turso](https://turso.tech)** | The database | Free tier |
| **A mail server** | Optional: any SMTP account, for reminders, news about events and forgotten passwords. Set it on Group settings once the site's up. Without one the site works, and people look at it for what's on | Often free |
| **Discord** | Optional: a server for the group, and a Discord application you create, for signing in and a bot | Free |
| **BoardGameGeek API token** | Optional: syncs collections automatically. Approval takes a week or more, so [ask for one](#1-ask-boardgamegeek-for-an-api-token) first. Until then, collections can be uploaded as a CSV export | Free, non-commercial use |

## Set it up

### 1. Ask BoardGameGeek for an API token

Register an application at <https://boardgamegeek.com/applications> (non-commercial). Once it's approved, create a token there: that's `BGG_API_TOKEN`. Carry on with the rest while you wait; you can add the token later.

### 2. Create the database

```sh
turso db create boardroom
turso db show boardroom --url          # → DATABASE_URL
turso db tokens create boardroom       # → DATABASE_AUTH_TOKEN
```

The tables are created on the first deploy: every production build applies any new migrations before it builds.

### 3. Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fwtwerner%2Fboardroom&project-name=boardroom&repository-name=boardroom&env=BETTER_AUTH_SECRET,CRON_SECRET,SETUP_CODE,DATABASE_URL,DATABASE_AUTH_TOKEN&envDescription=Secrets%20and%20the%20database&envLink=https%3A%2F%2Fgithub.com%2Fwtwerner%2Fboardroom%23environment-variables)

The button copies this repo into your GitHub account and asks for the variables below. Or fork the repo and import it at <https://vercel.com/new>, which makes pulling in updates a click (see [Updating](#updating)).

#### Environment variables

| Variable | |
| --- | --- |
| `BETTER_AUTH_SECRET`, `CRON_SECRET` | Random secrets: `openssl rand -base64 32` for each |
| `SETUP_CODE` | A code you make up, 12 characters or more, and type once to make the first account, so nobody else who finds the site can. Not needed when people sign in with Discord |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | From step 2 |
| `BETTER_AUTH_URL` | The site's address. On Vercel it defaults to the project's production domain, so set it only for a custom domain or another host |
| `BGG_API_TOKEN` | Optional: from step 1 |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | Optional: the Discord application and the group's server (see [Adding Discord](#adding-discord)) |
| `DISCORD_PUBLIC_KEY` | Optional: turns on the buttons on events' posts and the `/event` command (see [Events in Discord](docs/discord-setup.md#part-4-events-in-discord-optional)) |
| `DISCORD_COMMAND_NAME` | Optional: the slash command's name instead of `event`. Run `pnpm discord:commands` again after changing it |
| `SMTP_URL`, `EMAIL_FROM` | Optional, and easier set on Group settings, which wins over these: `smtps://user:password@host:465` (percent-encode special characters in the password), and who it's from, `Boardroom <games@example.com>` |
| `DEMO` | Optional: `on` makes the site a public demo of a made-up group that resets every night (see [The demo](docs/how-it-works.md#the-demo)). Give it a database of its own. Ignored with `SETUP_CODE`, `DISCORD_BOT_TOKEN` or `DISCORD_GUILD_ID` set |

[`.env.example`](.env.example) lists them all with notes.

### 4. Set up the group

Open the site. It asks for your name, email, a password and the setup code, and makes you the admin. (With Discord sign-in, sign in with Discord and make yourself an admin under **Admins** on Group settings: until someone is one, every member can.)

You land on **Settings**: your own settings, then **Group settings** for the whole group. Group settings opens with a checklist of what's left to get the site running (the time zone, inviting the group, [the tick](#reminders-and-the-morning-after), email, a second admin, a BGG token, and with Discord, the bot), each step linking to where it's done. Each section saves on its own, and a change shows across the site straight away, with no redeploy:

| Section | Setting | Default | |
| --- | --- | --- | --- |
| General | Site name | Boardroom | Page titles, the header, emails, and the button on posts in Discord |
| General | Time zone | UTC | Play dates and night times use it. The page offers the time zone of the device you're on |
| Events | Event name | Game night | What the group's own nights are called everywhere on the site |
| Events | Title for new events | `{date} ` and the night's name | What a new night is called unless someone names it. `{date}` is its date ("10/29/26"), `{game}` the game locked in for it or TBD: `{date} Game Night — {game}` makes "10/29/26 Game Night — TBD", then "10/29/26 Game Night — Root" once Root is locked in. Its thread has the same name. The page shows what a new one would be called as you type |
| Events | Minimum people for a date | 2, or 3 for a casual night | Picking a date, how many need to be able to come for a date to be worth setting. A date with fewer shows as too few |
| Events | Reminder (hours before) | 3 | How many hours before a night starts whoever's going or a maybe is reminded, by email or with a reply on its post. `0` turns it off. Needs [the tick](#reminders-and-the-morning-after) |
| Events | Event length (hours) | 3 | Hours, for when an event ends in people's calendars. Events only have a start time otherwise |
| Events | Track who won | off | A *Who won?* on each game logged, and win records on Stats, games' pages and people's pages, set against even odds (what they'd win if everyone at the table had the same chance). Off, nothing about winning shows |
| Events | Tables at events | off | Events can have tables, each with its own game, start time and seats, for more people than one game seats or a day of games. Off, tables don't show anywhere, and any an event had come back when it's turned on |
| Events | A casual night too | off | A second, casual night with its own name, title and channels (see [Core and casual nights](docs/how-it-works.md#core-and-casual-nights)) |
| Joining | People can join without Discord | off | With Discord sign-in: admins can also invite people by link, who sign in with a password. Without Discord it's always on |
| Joining | *Casual night* players can sign in | off | With a casual night and Discord sign-in: anyone in the Discord server without the member role signs in with an account for the casual night only. Admins move people up, down or out on **People and access** (see [Casual accounts](docs/how-it-works.md#casual-accounts)) |
| Joining | Most people per link | 30 | The most people a link for the group's chat lets in, including links already out |
| Joining | Days before a link expires | 7 | How long a new link for the group's chat works. Admins can turn one off sooner |
| Rankings | Heavy games start at BGG weight | 2.75 | Where the two rankings, Heavy games and Light games, split. The page shows how the group's own games would split as you change it |
| Rankings | Show people's BGG ratings | off | Each person's own BGG rating beside their face on a game's page, and on the shelf when you point at a face. Off, BGG ratings still suggest faces, settle clear calls when ranking and count in the planner, out of sight |
| Rankings | Show each guess as | the chance they'd love it | How the site shows the model's guess for a game someone hasn't rated: the chance they'd love it, with the odds of each face (😍 🙂 😐 🙁), or the chance they'd like it more than their average game. It's the same guess either way. Groups set up before faces were the default keep the second |
| Discord | Member role | none | Who's a member the first time they sign in; after that admins decide on **People and access**, and the bot keeps the role in step (see [Who can sign in](docs/how-it-works.md#who-can-sign-in)) |
| Discord | Welcome channel | the usual place | Where someone invited to the core group's nights is greeted, instead of its announcements, events or plays channel (see [Inviting people](docs/discord-setup.md#part-5-inviting-people-to-the-core-groups-events-optional)) |
| Discord | Plays channel | none | Where plays logged on the site are posted, and where hand-written ones are read from. One for each kind of night |
| Discord | Events channel | none | Where each kind of night is posted, with its thread: a text channel or a forum. Needs `DISCORD_PUBLIC_KEY` |
| Discord | Announcements channel | none | A chat channel each kind of night is announced in, with its details and a link to its post, for events channels people don't read as they chat (a forum, say). The announcement takes the night's ping |
| Discord | Ping when an event is posted | nobody | Who a night's post (or its announcement, when there is one) pings when it first goes up: @here, @everyone or a role. A night still picking its date pings when its date's set instead |

**Email** has its own section: the mail server's name, port, username and password, and who emails come from. Saving it signs in and sends you a test email first, and nothing's saved if that fails. The password is stored encrypted with `BETTER_AUTH_SECRET` and never shown again, so changing that secret means typing it in again. Resend's free plan suits a group with a domain of its own (`smtp.resend.com`, username `resend`, an API key as the password); without one, a Gmail address and an [app password](https://myaccount.google.com/apppasswords) work.

The Discord section shows on a site with Discord, and lists the server's channels and roles once the bot is in the server.

### 5. Invite the group

On **Settings → People and access**, make a link and send it wherever the group talks. A link for the group's chat lets in up to 30 people for a week (both set under Joining); a link for one person works once, and can be for someone in past plays, who gets those plays. Every member can edit and delete the group's plays and events, so keep the link to the group.

Someone who forgets their password can have a link emailed to an address they've confirmed, or an admin makes them one on the same page. If the only admin is locked out, run `node scripts/with-env.mjs .env.production pnpm password:link their@email`.

### Adding Discord

From the start or any time later: follow [docs/discord-setup.md](docs/discord-setup.md). You create the application, and the server owner only opens a link to add the bot ([docs/server-owner.md](docs/server-owner.md) is written for them). A group that started without Discord keeps its passwords: people connect their Discord account on Settings, then sign in either way.

#### Import the history

Tap **Sync from Discord** at the bottom of Events to import the plays channel's history. For a long history, run the same sync from your machine, where there's no time limit. It picks up where it left off:

```sh
pnpm install
pnpm sync .env.production     # a file with the production variables (gitignored)
```

After that, a nightly cron (`vercel.json`, 09:00 UTC) syncs Discord, BGG collections and Board Game Arena.

### Reminders and the morning after

Vercel's Hobby crons only run once a day, so the rest of the site's timed work goes through `/api/cron/tick`, which something has to call every few minutes. Each call:

- reminds whoever's going or a maybe a few hours before an event, and anyone bringing games to bring them (by email, or with a reply on its Discord post)
- the morning after, asks whoever made the event to log it if nothing's been logged
- makes the next of each repeating event once one's over
- tells whoever started a date poll when their day to decide by comes, and says so when every date on offer has gone by
- refreshes a few BGG collections, so a game someone adds on BGG reaches the shelf within the hour

A free scheduler like [cron-job.org](https://cron-job.org) calls it on time: make a job that sends a GET to `https://<your-domain>/api/cron/tick` every 5 minutes with the header `Authorization: Bearer <CRON_SECRET>`, and use its test run to check it gets a 200. Group settings' checklist shows when the tick was last called.

The repo also has a GitHub Actions workflow that calls the tick every 15 minutes (`.github/workflows/tick.yml`), once you add two repository secrets:

```sh
gh secret set SITE_URL      # https://<your-domain>
gh secret set CRON_SECRET   # the same value as in Vercel
```

GitHub runs scheduled workflows when it has room, often hours late, so keep it as a backup: each reminder goes out once, however many schedulers call the tick. It's free for a public repo. On a private one each run counts against the free Actions minutes, so run it hourly (change `"2-59/15 * * * *"` to `"7 * * * *"`). GitHub turns scheduled workflows off in a repo with no activity for 60 days, and in a new fork until you open its **Actions** tab.

## Updating

Pull this repo's changes into your copy and Vercel redeploys it, applying any new migrations first. With a fork, that's GitHub's **Sync fork** button. With a copy from the Deploy button:

```sh
git remote add upstream https://github.com/wtwerner/boardroom.git   # once
git pull upstream main && git push
```

Posts already up in Discord take on a new look the next time their event changes. To update them all at once, run `node scripts/with-env.mjs .env.production pnpm refresh:posts --dry-run`, check what it lists (it also reposts any post someone deleted), then run it without `--dry-run`.

### Deploying from GitHub Actions instead

Vercel's GitHub app, which deploys a connected repo, also writes to it: a status on each commit, and it can set your site's address as the repo's website. To keep a public repo free of that, disconnect the project from the repo (in Vercel, **Settings → Git → Disconnect**) and let `.github/workflows/deploy.yml` deploy it once `ci` passes on `main`. Vercel still builds it, so the build log and settings stay there, and the workflow's log only says whether it worked.

```sh
vercel link                                                       # once, to make .vercel/project.json
gh secret set VERCEL_TOKEN        # a token from vercel.com/account/tokens, scoped to the project's team
gh secret set VERCEL_ORG_ID       # "orgId" in .vercel/project.json
gh secret set VERCEL_PROJECT_ID   # "projectId" in .vercel/project.json
```

Without the three secrets the workflow does nothing, so a project that stays connected deploys the usual way.

## Developing

With Node 24 (`.tool-versions` has the exact version) and pnpm:

```sh
pnpm install
cp .env.example .env.local
pnpm db:migrate
pnpm seed:dev     # a fake group (Sam, Alex, Jordan, Casey) with about 40 plays
pnpm dev
```

The sign-in page then has **Sign in as…** buttons for the seeded members; Sam is the admin. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest: the checks to run before a pull request, testing against a Discord server of your own, where code goes, and migrations.

## License

[MIT](LICENSE). The symbols on Discord posts (`assets/discord-emoji`) are [Font Awesome Free](https://fontawesome.com) icons, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The meeple is [Tabler Icons](https://tabler.io/icons)' `meeple-filled`, under [MIT](https://github.com/tabler/tabler-icons/blob/main/LICENSE). Game data comes from [BoardGameGeek](https://boardgamegeek.com) under its [API terms](https://boardgamegeek.com/wiki/page/XML_API_Terms_of_Use), which allow non-commercial use only: run Boardroom for your group, not as a paid service.
