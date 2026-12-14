import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { CASUAL_NIGHT, DISCORD_BOT, GUESS_SHOWN, MIN_PEOPLE, NIGHT_NAMES, TABLES, TRACK_WINS } from "@/config";
import { emailReady } from "@/lib/email";
import { MUST_PLAY_LIMIT, SENTIMENTS } from "@/db/enums";
import { PageHeader, Panel, Skeleton, TextLink } from "@/components/ui";
import { AVERAGE_RANGE, BANDS, OWN_AVERAGE_FROM, TYPICAL_AVERAGE } from "@/lib/bgg-ratings";
import { MIN_EVIDENCE, MISERY_CHANCE } from "@/lib/recommend";
import { MIN_GAMES, MIN_SHARED } from "@/lib/taste-insights";
import { KNOWS_IT_PLAYS } from "@/lib/night";
import { NEW_ON_SHELF_DAYS } from "@/lib/new-on-shelf";
import { CLEAR_BGG_GAP } from "@/lib/ranking";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { inSentence } from "@/lib/text";
import { requireUser } from "@/lib/session";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { UPCOMING_PER_GROUP } from "@/lib/upcoming";
import { BEST_GAME_MIN, MIN_CONTESTS } from "@/lib/wins";

export const metadata: Metadata = { title: "How it works" };

// The two lists by their names, for use mid-sentence
const heavy = inSentence(TIER_LABEL.heavy);
const light = inSentence(TIER_LABEL.light);

const SECTIONS = [
  ["votes", "Ratings and votes"],
  ["rankings", "Rankings"],
  ["replay", "Replay this or that"],
  ["discover", "Discover's percentages"],
  ["taste", "Group taste"],
  ["wins", "Who wins"],
  ["plan", "The planner"],
  ["dates", "Picking a date"],
  ["online", "Playing online"],
  ["data", "Where the data comes from"],
] as const;

/** What every number on the site means and where it comes from, in one place. */
export default function AboutPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <About />
    </Suspense>
  );
}

/** The whole of it for members. It explains the core group's nights too, so a casual account gets their own night's part */
async function About() {
  const me = await requireUser();
  // The nights by the names this group gives them, for use mid-sentence
  const core = inSentence(NIGHT_NAMES.core);
  const casual = inSentence(NIGHT_NAMES.casual);
  if (me.access !== "member") return <CasualAbout casual={casual} />;
  return (
    <>
      <PageHeader title="How it works" />
      <div className="grid max-w-5xl gap-10 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="On this page" className="lg:sticky lg:top-10 lg:self-start">
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm lg:flex-col">
            {SECTIONS.filter(([id]) => id !== "wins" || TRACK_WINS).map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-accent underline-offset-4 hover:underline">
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="max-w-2xl space-y-12 text-sm leading-relaxed">
          <Part id="votes" title="Ratings and votes">
            <p>Each game has three things you can set, from its page or from Rankings → Rate games. They answer different questions.</p>
            <Facts
              rows={[
                [
                  "Rating",
                  <>
                    Do you like it? {SENTIMENTS.map((s) => `${SENTIMENT_LABEL[s].emoji} ${SENTIMENT_LABEL[s].label}`).join(", ")}. A ranking
                    answers a different question, which you like more; your taste is worked out from both.
                  </>,
                ],
                ["Your BGG ratings", <BggRatings key="bgg" />],
                [
                  "Want to play",
                  <>
                    You&apos;d like it on the table soon, whether you&apos;ve played it or not. It&apos;s the &ldquo;N want to play&rdquo; on Home
                    and the Shelf, and it clears once you play the game, so the counts are about what people want next. Tap it again if you still
                    want to.
                  </>,
                ],
                [
                  "🔥 Must play",
                  <>
                    The few games you really want next. You hold {MUST_PLAY_LIMIT} at a time, and a vote comes back once you play its game. One
                    person&apos;s must-play counts for more than one person wanting to play it.
                  </>,
                ],
              ]}
            />
            <p>
              Only a play dated on or after a vote clears it. {DISCORD_BOT ? "If an old event is imported from Discord later" : "If an old play is logged later"}, votes you cast since then stay put.
            </p>
          </Part>

          <Part id="rankings" title="Rankings">
            <p>
              You keep two rankings, so games are only compared with their own kind: <strong>{TIER_LABEL.heavy}</strong>, the longer,
              heavier ones (BGG weight {HEAVY_WEIGHT} and up), and <strong>{TIER_LABEL.light}</strong>, everything lighter.
              {CASUAL_NIGHT && ` Which kind of event a game was played at doesn’t matter: a game played at ${casual} that’s heavy enough is still one of the ${heavy}.`} A
              game in the wrong list can be moved from its page, for everyone.
            </p>
            <p>
              Each ranking is every game of that kind you&apos;ve played, best first. A new game is placed with a few &ldquo;which would you
              rather play?&rdquo; questions, each halving the part of your list it could go in. Drag to adjust. If you rate on BGG,{" "}
              <em>Let my BGG ratings answer the clear ones</em> skips any question between two games {CLEAR_BGG_GAP} or more points apart in your
              BGG ratings, so only the close calls are asked.
            </p>
            <p>
              The group list&apos;s <strong>Ranked above</strong> column: for each person who ranked a game, the share of their other games it&apos;s
              ranked above, averaged across them. 100% is the top of every list, 50% the middle, 0% the bottom. A 5-game list and a 20-game list
              count the same.
            </p>
            <p>
              One imaginary 50% vote is added to every game, so a game few people have ranked sits nearer the middle. One person&apos;s #1, and
              nobody else&apos;s, comes out at 75%.
            </p>
            {CASUAL_NIGHT && (
              <p>
                Each kind of event has its own group list, from the rankings of the people who come to it: {core}&apos;s is everyone in the
                group, and {casual}&apos;s is everyone who&apos;s played at it in the last year. Same games, same scoring, so you can see how
                the two rooms differ. A game&apos;s page shows where it stands in each.
              </p>
            )}
            <p>
              Everything that uses rankings (the group lists, the planner, Discover&apos;s percentages) uses a game&apos;s place in its
              own list. Love it / Like it ratings are a single scale across both.
            </p>
          </Part>

          <Part id="replay" title="Replay this or that">
            <p>
              <TextLink href="/rankings/replay">Replay this or that</TextLink> ranks everything you&apos;ve played again from scratch, for when
              your tastes have moved on. Your current list stays hidden so it doesn&apos;t sway your answers, and which game is on the left is
              random.
            </p>
            <p>
              Every answer counts toward the result (a Bradley–Terry model), so one odd pick is outvoted by the rest, unlike the quick placing
              above where each answer is final. Each question is the pair it&apos;s least sure about. It asks about n × log₂ n questions: 64 for
              16 games. You can stop once every game has come up twice.
            </p>
            <p>Answers are kept in your browser until you save. Saving replaces your whole list, drag-and-drop changes included.</p>
          </Part>

          <Part id="discover" title="Discover's percentages">
            {GUESS_SHOWN === "faces" ? (
              <p>
                A percentage is the chance someone would love a game: give it a 😍. Behind it are the odds of each face, 😍 🙂 😐 🙁, from where the
                game would likely sit among what they&apos;ve rated and how often they give each face. Most of what people rate they like, so for most
                games a 🙂 is likely; the chance of a 😍 is what sets one apart. The card says how sure it is: a <em>good</em>, <em>fair</em> or{" "}
                <em>rough guess</em>, and a rough one spreads its odds across all four faces.
              </p>
            ) : (
              <p>
                A percentage is the chance someone would enjoy a game more than the average game they&apos;ve rated: rank it in the top half of what
                they&apos;ve rated. Most of what people rate they like, so their average game is a good one, and 50% is a fair bet. The card says how
                sure it is: a <em>good</em>, <em>fair</em> or <em>rough guess</em>.
              </p>
            )}
            <p>
              Everything people say counts, each read against how that person usually rates, since one person&apos;s 7 is another&apos;s 9:
              faces, where a game sits in their ranking, and their own BGG ratings. From that, a model (a Gaussian process, the statistics
              behind many recommenders) guesses each game from four things together: what the whole group tends to like, what that person
              likes on top of it, what the others think of that very game, and BGG&apos;s rating. Games count as alike by their mechanics,
              categories, designers, themes and weight. A sample of BGG players, showing which games the same people rate highly together,
              gives a game&apos;s page its <em>Fans also rate highly</em>; it doesn&apos;t sway the percentages, since on the group&apos;s own
              ratings it didn&apos;t make them any better. Someone with only a few ratings leans on the group; the more they rate, the more it&apos;s
              theirs.
            </p>
            <p>
              The reasons on a card are the model&apos;s own, not a story told afterwards: each guess is a sum of what people have said, so
              &ldquo;Like Brass, which you love&rdquo; is the rating that moved it most among the games that are like it, sharing much of their
              mechanics, themes and designers. A game you love can also lift a guess just by being as heavy, which a card says as &ldquo;You rate
              games about this heavy highly&rdquo; rather than calling the two alike. Tested on the games people had already rated, each
              hidden and guessed as if it were new, it put about 7 in 10 pairs of games in the right order, and a 70% came true about 70% of the
              time{GUESS_SHOWN === "faces" ? "; the odds of each face came true about as often as they said, though a 😍 given over 60% came true a little less often" : ""}.
              BGG&apos;s rating alone gets most of the way; what you&apos;ve each said adds the rest.
            </p>
            <Facts
              rows={[
                ["Who counts", `People who've rated or ranked ${MIN_EVIDENCE} games. With fewer, a guess is mostly the group's taste, not theirs.`],
                ["The line of faces", `Where each person sits, ${GUESS_SHOWN === "faces" ? "from 🙁 to 😍, by the odds of each face" : "from below their average game to above it"}. Bunched up, you agree; spread out, it splits you. A face with a dot is what they've said; a faint one is a rough guess.`],
                ["Group number", `The average of everyone's ${GUESS_SHOWN === "faces" ? "chances of a 😍" : "chances"}. Lists put a game lower when someone is unlikely to enjoy it (under ${Math.round(MISERY_CHANCE * 100)}%, and the model fairly sure), so one unhappy player isn't outvoted.`],
                ["On the Shelf", "Pick who's playing and the shelf keeps to games for that many, puts the ones they own first, and then what they'd enjoy most together, by the same group number for just them, a little higher for a game best at their count and lower for one BGG advises against at it. Games none of them has a say or a guess on go last."],
                ["Why?", "Each card's Why? lists everyone: what they've said, or the guess, how sure it is and its main reason."],
                ["Quick rate", "Asks about one game at a time, the ones you've likely played that the model is least sure of for you first, so a few answers do the most good."],
                ["2-player games", "Games for 2 players at most are hidden unless you switch on Include 2-player games."],
                ["Want it / Not for me", "Want it is a vote for the buy list. Not for me stops the game being suggested to you."],
                ["Wanted", "Every game nobody owns that's on someone's BGG wishlist or the buy list, whatever kind of event it suits. Most wanted first: each wishlist it's on and each Want it vote counts one, then the keenest BGG wishlist priority (must have first), then the group number. A wishlist entry marked \"don't buy this\" doesn't count."],
              ]}
            />
            <p>
              <strong>New and upcoming</strong>, under each kind of event&apos;s best bets on Discover, is games nobody owns, in three groups: campaigns yet to open, from a list BGG members keep; recent games from BGG&apos;s Kickstarter and Gamefound families, dated this
              year or later; and new games trending on BGG or on someone&apos;s wishlist. Their percentages work the same way but leave out BGG&apos;s rating, which comes mostly from fans this early, and up to{" "}
              {UPCOMING_PER_GROUP} at 50% or better show in each group for each kind of event. BGG doesn&apos;t say whether a campaign is funding now or a game is already out, so check its page.
            </p>
          </Part>

          <Part id="taste" title="Group taste">
            <p>
              <TextLink href="/people/taste">Group taste</TextLink> (from People) says what the ratings show about each of you and the group, and
              only what they back up. With a hundred mechanics, designers and themes to check, some would look like a pattern by luck alone, so
              every claim is a test.
            </p>
            <Facts
              rows={[
                ["Leans toward", `A mechanic, designer, theme or kind of game someone rates above (↑) or below (↓) their average, over ${MIN_GAMES} or more games. Clear ones pass a false-discovery check: of everything said this way, about 1 in 10 at most should be luck. A dashed one marked "maybe" is an early sign that could still be chance.`],
                ["How alike you are", `From the games a pair has both rated (${MIN_SHARED} or more). It's only called alike, different or opposite when the likely range of their agreement says so; otherwise "?".`],
                ["BGG's average", "How closely someone's ratings follow BGG's average rating."],
                ["Weight", "How each person rates games by BGG weight, smoothed over games near each weight. The dot is where they rate games highest."],
                ["Agree on / split you", "Games several of you have rated, where your takes are closest, or furthest apart."],
              ]}
            />
          </Part>

          {TRACK_WINS && <WinsPart />}

          <Part id="plan" title="The planner">
            <p>
              An event&apos;s recommendations (on its page) score the shelf from what the people coming have said, after leaving out games that don&apos;t fit the player
              count, time or weight (and, if ticked, that nobody coming owns). Points for each person coming:
            </p>
            <Facts
              rows={[
                [
                  "How much they'd enjoy it",
                  `Up to ±3.75, on the same scale as Discover: what they've said (their face, where it sits in their ranking, their own BGG rating, read against how they usually rate: ${SENTIMENT_LABEL.love.emoji} about +2, ${SENTIMENT_LABEL.like.emoji} about 0, ${SENTIMENT_LABEL.nope.emoji} about −3), or for a game they haven't, the model's guess, which stays near 0 when it's unsure`,
                ],
                ["Very unlikely to enjoy it", `−2 more: a ${SENTIMENT_LABEL.nope.emoji}, or a sure guess like one. One unhappy player sours the table`],
                ["Want to play", "+2"],
                ["🔥 Must play", "+4"],
              ]}
            />
            <p>Then, once per game:</p>
            <Facts
              rows={[
                ["Best at this player count", "+1.5 (BGG voters)"],
                ["Not recommended at this player count", "−1.5, when most BGG voters say so"],
                ["Never played together", `+2 if nobody coming has played it with the group, else +1${CASUAL_NIGHT ? ` (always +1 at ${casual})` : ""}`],
                ["Played in the last 2 weeks", "−2 (2–4 weeks: −1)"],
                ["Not played in 4 months", "+0.5"],
                ["New on the shelf", `+1 for ${NEW_ON_SHELF_DAYS} days after someone adds it`],
                ...(CASUAL_NIGHT
                  ? ([
                      [`Played 3+ times at ${casual}`, `+1, when planning the ${casual}`],
                      [
                        "Nobody coming has played it",
                        `−1.5, when planning the ${casual}: someone has to teach it. Not if someone coming has logged ${KNOWS_IT_PLAYS} or more plays of it on BGG`,
                      ],
                    ] as [string, string][])
                  : []),
              ]}
            />
            <p>
              The labels on each game (&ldquo;Sam loves it&rdquo;, &ldquo;Best at 4&rdquo;, &ldquo;Suits Sam&apos;s taste&rdquo;, &ldquo;Sam rates it 9
              on BGG&rdquo;) say which of these apply. A game none of the people coming have played with the group says who has played it elsewhere
              ({KNOWS_IT_PLAYS} or more plays logged on BGG), since they can teach it: &ldquo;Alex knows it: 12 plays on BGG&rdquo;. The taste guess is what lets a game nobody has played yet compete with the group&apos;s favorites; tick &ldquo;Only games
              nobody coming has played with the group&rdquo; to see just those. Legacy games (BGG&apos;s Legacy Game mechanic, like Gloomhaven or Pandemic
              Legacy) are left out, since they&apos;re a run of sessions rather than a pick for one.
            </p>
            <p>
              Each event&apos;s recommendations start &ldquo;Who&apos;s coming?&rdquo; from who&apos;s going: members by name, and everyone else as
              others coming. Maybes aren&apos;t counted. Until anyone has answered, it starts with every member. Change it before you pick.{" "}
              {CASUAL_NIGHT ? `At ${core} the game is decided by votes` : "The game is decided by votes"}: everyone taps &ldquo;I&apos;d play
              it&rdquo; on any proposal they would, and anyone locks one in. Votes don&apos;t add points to the recommendations.
            </p>
            {CASUAL_NIGHT && (
              <p>
                Planning <strong>{casual}</strong> is different: &ldquo;never played&rdquo; and how recently it was played count only{" "}
                {casual} plays, and it starts with games up to weight 2.5, 2 hours, and two seats for people who aren&apos;t members.
                Plans belong to their event: a play at {casual} doesn&apos;t tick off a plan for {core}.
              </p>
            )}
          </Part>

          {TABLES && (
            <Part id="tables" title="Tables">
              <p>
                When more people are coming than one game seats, an event can have tables: each one a game (or one to decide once people sit down), a
                start time and a number of seats, which is the game&apos;s most players unless it&apos;s given another. Anyone going adds one with{" "}
                <strong>Add a table</strong> and hosts it. An event without tables is planned as one table, the way it always was.
              </p>
              <p>
                Seats go first come, first served. Once a table is full, anyone else who sits down waits, and when someone gets up, the first in line moves up.
                You can&apos;t sit at two tables that are on at the same time: two tables clash when they start together, or when one starts before the
                other&apos;s game is over (by BGG&apos;s longest playing time). Taking a seat at one takes you off the other; waiting for a seat doesn&apos;t, so
                you keep yours until one opens. Saying you can&apos;t make it takes you off every table. For a long event, say when you&apos;ll get there
              and leave, and a table that starts outside those times is greyed out.
              </p>
              <p>
                A table that hasn&apos;t picked its game gets its own recommendations, scored for the people sitting there, and anyone who can change the table
                picks one with <strong>Play it here</strong>. <strong>Suggest tables</strong> splits everyone going who isn&apos;t at a table into as many
                tables as you pick, each with the game that suits the people there best, by the same points. A table with a game says who there knows it ({KNOWS_IT_PLAYS} or more plays, with the group or on BGG) and
                whose first time it is. While it&apos;s on, choose the table as you log a game, and its players are filled in.
              </p>
            </Part>
          )}

          <Part id="dates" title="Picking a date">
            <p>
              An event can start with its date TBD and a few dates on offer. For each one you say <strong>Works</strong>, <strong>If I have to</strong> or{" "}
              <strong>Can&apos;t</strong>. Once you&apos;ve answered any date, the ones you left count as can&apos;t, except a date added since your last
              answer: that one waits for you.
            </p>
            <p>
              <strong>Set the date</strong> lists the dates best first: the most people who can come (works or if they have to), then the fewest who&apos;d
              only come if they have to, then the soonest. Setting one puts everyone down as they answered: works is going, if I have to is a maybe, can&apos;t
              is can&apos;t make it. If that date falls through, it stays on the list crossed out, with those answers, and every other answer stays as it was.
            </p>
            <p>
              {CASUAL_NIGHT
                ? `A poll for ${core} waits on the members, and one for ${casual} on its people: everyone who's played at one in the last year, and everyone with an account for it. `
                : "It waits on the members. "}
              A date where everyone it waits on can come says so; otherwise the best date is marked, as long as enough can come and no other date is level with it (
              {MIN_PEOPLE.core}
              {CASUAL_NIGHT && MIN_PEOPLE.casual !== MIN_PEOPLE.core ? ` for ${core}, ${MIN_PEOPLE.casual} for ${casual}` : ""}, counting guests too), and a date
              with fewer says too few. {DISCORD_BOT
                ? "Once the last of them answers, whoever started it is pinged in its thread to set the date."
                : emailReady() && "Once the last of them answers, whoever started it is emailed to set the date."}
            </p>
          </Part>

          {CASUAL_NIGHT && (
            <Part id="nights" title={`${NIGHT_NAMES.core} and ${casual}`}>
              <p>
                {DISCORD_BOT && `${NIGHT_NAMES.core} and ${casual} log plays in their own Discord channels. Both are read, and every `}
                {DISCORD_BOT ? "play" : "Every play"} says which kind of event it was. Only the group can sign in here; people who only come to {casual} show up as names in the logs, and if one of them joins later,
                their history is already waiting.
              </p>
              <Facts
                rows={[
                  ["Counts both kinds", `What you've played (so it's yours to rate and rank), clearing your votes when you play a game, and the shelf's play counts.`],
                  ["Home and Stats", `Their numbers count both kinds, split by color: green for ${core}, gold for ${casual}. Home's last time is the latest of either kind.`],
                  [
                    "Switches between them",
                    `Past events and Discover's group picks. Discover's best bets for each kind of event show its kind of game, at its usual table size: ${heavy} (weight ${HEAVY_WEIGHT} and up) for ${core}, ${light} for ${casual}, no heavier than 4 in 5 of the games it has played.`,
                  ],
                ]}
              />
            </Part>
          )}

          <Part id="online" title="Playing online">
            <p>
              <TextLink href="/online">Online</TextLink> lists our games that Board Game Arena has: ones we&apos;ve played together (favorites
              first), shelf games we&apos;ve never played, and wishlist or buy-list games nobody owns, to try before buying. <strong>Recommended on
              BGA</strong> scores BGA games nobody owns or has played with the group the same way as{" "}
              <a href="#discover" className="text-accent underline-offset-4 hover:underline">Discover&apos;s percentages</a>, for any player count,
              since two people can play online.
            </p>
            <Facts
              rows={[
                ["Up for it on BGA", "You'd play it there with the group. It's separate from want to play, and nothing clears it: plays on BGA aren't logged here."],
                ["BGA name", "Set in Settings so the others can find you on BGA."],
                ["Premium", "Some BGA games need Premium, but only for whoever opens the table. Tick it in Settings if you have it, and those games say you can host."],
              ]}
            />
          </Part>

          <Part id="data" title="Where the data comes from">
            <Facts
              rows={[
                [
                  "Plays",
                  !DISCORD_BOT ? "Logged on the event's page once it starts, or with Log a play on Events." : `Logged on the event's page once it starts, or with Log a play on Events (and posted to that kind's Discord channel), or written by hand in ${CASUAL_NIGHT ? "either channel" : "the channel"}. The sync reads hand-written posts every night and when anyone taps Sync from Discord, and picks up edits to posts for two weeks. A play logged both here and in Discord is only counted once.`,
                ],
                ["Shelf", "Everyone's BGG collection: from the BGG username in Settings, refreshed nightly, or a CSV export uploaded there. It brings your own BGG ratings and logged plays too. Editions of one game are one game on it, with everyone's copies and every play: ones BGG links with the same name (Citadels from 2000 and 2016), and a big box or special edition named for the game inside (The Castles of Burgundy: Special Edition). Its filters go by BGG's details: the player count poll, the longest time on the box, and weight from 1 to 5. Sorting by Must play first puts the games people marked 🔥 at the top. A search is kept in its link, to share, and can be saved under a name."],
                ["Game details", "Player counts, the counts BGG's voters call best or advise against, weight, mechanics and ratings come from BGG."],
                ["Board Game Arena", "Which games are on BGA, matched to BGG by id, from BGA's public game list every night. BGG details for BGA's 400 most played games are fetched a batch a night so they can be recommended. BGA has no way to read anyone's plays without signing in."],
              ]}
            />
          </Part>
        </div>
      </div>
    </>
  );
}

/**
 * How it works for a casual account: rating, ranking and the Ranked above column, their night's list,
 * and how their ratings and collection plan their night. Nothing of the core group's.
 */
function CasualAbout({ casual }: { casual: string }) {
  return (
    <>
      <PageHeader title="How it works" />
      <div className="max-w-2xl space-y-12 text-sm leading-relaxed">
        <Part id="votes" title="Ratings and votes">
          <p>Each game has three things you can set, from its page or from Rankings → Rate games.</p>
          <Facts
            rows={[
              ["Rating", <>Do you like it? {SENTIMENTS.map((s) => `${SENTIMENT_LABEL[s].emoji} ${SENTIMENT_LABEL[s].label}`).join(", ")}.</>],
              ["Your BGG ratings", <BggRatings key="bgg" />],
              ["Want to play", "You'd like it on the table soon, whether you've played it or not. It clears once you play the game."],
              ["🔥 Must play", `The few games you really want next. You hold ${MUST_PLAY_LIMIT} at a time, and a vote comes back once you play its game.`],
            ]}
          />
        </Part>

        <Part id="rankings" title="Rankings">
          <p>
            You keep two rankings, so games are only compared with their own kind: <strong>{TIER_LABEL.heavy}</strong>, the longer, heavier ones
            (BGG weight {HEAVY_WEIGHT} and up), and <strong>{TIER_LABEL.light}</strong>, everything lighter. Each is every game of that kind
            you&apos;ve played, best first. A new game is placed with a few &ldquo;which would you rather play?&rdquo; questions; drag to adjust.
          </p>
          <p>
            The group list is {casual}&apos;s: the rankings of everyone who&apos;s played at it in the last year. Its <strong>Ranked above</strong> column
            is, for each person who ranked a game, the share of their other games it&apos;s ranked above, averaged across them. 100% is the top of
            every list, 50% the middle. One imaginary 50% vote is added to every game, so a game few people have ranked sits nearer the middle.
          </p>
        </Part>

        <Part id="dates" title="Picking a date">
          <p>
            An event that&apos;s still picking a date offers a few, and you say which work: <strong>Works</strong>, <strong>If I have to</strong> or{" "}
            <strong>Can&apos;t</strong>. Anyone can suggest another date. Whoever runs the event sets it, and everyone&apos;s then down as they
            answered: works is going, if I have to is a maybe.
          </p>
          <p>
            A poll for {casual} waits on its people: everyone who&apos;s played at one in the last year, and everyone with an account for it. Once
            they&apos;ve all answered, whoever started it is told.
          </p>
        </Part>

        <Part id="discover" title="Discover's percentages">
          <p>
            A percentage on <TextLink href="/discover">Discover</TextLink> is the chance someone would enjoy a game more than the average game they&apos;ve rated: rank
            it in the top half of what they&apos;ve rated. It comes from what everyone has said (faces, rankings and BGG ratings, each read against
            how that person usually rates), what the others think of that very game, the games they&apos;ve rated that it&apos;s most like, and
            BGG&apos;s rating; 50% means no idea either way. The big number on a card is the average for {casual}&apos;s people, and the line of
            faces under it shows where each of them sits. People count once they&apos;ve rated or ranked {MIN_EVIDENCE} games.
          </p>
        </Part>

        <Part id="online" title="Playing online">
          <p>
            <TextLink href="/online">Online</TextLink> lists everyone&apos;s games that Board Game Arena has, and BGA games that would go down
            well. Tick <strong>Up for it on BGA</strong> on a game you&apos;d play there, and add your BGA name in Settings so the others can
            find you.
          </p>
        </Part>

        <Part id="plan" title="Planning an event">
          <p>
            On an event you&apos;re going to, your ratings, rankings and votes count toward the games it suggests, like everyone else&apos;s
            there, and the games in your BGG collection are ones you can say you&apos;ll bring. Anyone going can ask someone who owns a game to
            bring it, answer for a friend they&apos;re bringing, or count others coming. <TextLink href="/shelf">Shelf</TextLink> has everyone&apos;s
            games; pick {casual}&apos;s regulars to see what could come.
          </p>
          {TABLES && (
            <p>
              A big event can have tables, each with its own game, start time and seats. Anyone going can add one and host it. Sit at one with{" "}
              <strong>Sit here</strong>; when it&apos;s full, you wait for a seat, and the first in line gets the next one that opens.
            </p>
          )}
          <p>
            After the event, log what was played on its page. {(DISCORD_BOT || emailReady()) && `The morning after, you get ${DISCORD_BOT ? "a message from the bot in Discord" : "an email"} with any games you played and haven't rated yet.`}
          </p>
        </Part>
        {TRACK_WINS && <WinsPart />}
      </div>
    </>
  );
}

/** Who won and the win records, for a group that tracks them (wins.ts) */
function WinsPart() {
  return (
    <Part id="wins" title="Who wins">
      <p>
        Each game on an event&apos;s page has <strong>Who won?</strong> under it, and so does Log a play when it&apos;s one game. Tap each winner, more than one for a tie or a
        team; tap everyone for a co-op game you won together, or pick <em>Everyone lost</em> or <em>No winner</em>.{DISCORD_BOT && " Its post in Discord says who won too."}
      </p>
      <Facts
        rows={[
          ["Counts", "A game someone won and someone else didn't. Co-op games count for the table instead, and a game with no winner (a teach game, one you didn't finish) or nothing said counts for nothing."],
          ["Even odds", "What someone would win if everyone at the table had the same chance: a quarter of a win at a table of four, half each for two winners of four. Winning 3 of 10 games of four is about 1 more than even odds (2.5)."],
          ["Who wins", `On Stats, for anyone with ${MIN_CONTESTS} or more games with a winner: their wins, how they compare with even odds, and the game they win most beyond them (${BEST_GAME_MIN} games or more, won twice or more).`],
          ["Most wins in a row", "Games with a winner that someone played, in a row, all won by them."],
          ["A game's page", "Each player's plays and wins, who won each play, and how often you've won it together if it's a co-op game."],
        ]}
      />
    </Part>
  );
}

function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-8 space-y-3">
      <h2 id={`${id}-title`} className="font-wide text-lg">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <Panel>
      <dl className="divide-y divide-line">
        {rows.map(([term, detail], i) => (
          <div key={i} className="grid gap-1 px-3 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-3">
            <dt className="font-semibold">{term}</dt>
            <dd className="text-slate">{detail}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/** How someone's own BGG ratings are read as faces and where else they count, from bgg-ratings.ts */
function BggRatings() {
  const at = (sentiment: string) => BANDS.find((b) => b.sentiment === sentiment)!.from;
  const points = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? "point" : "points"}`;
  const example = (sentiment: string) => TYPICAL_AVERAGE + at(sentiment);
  return (
    <>
      If you add your BGG collection, the ratings you gave games there come with it. On Rate games and a game&apos;s page, a game you
      haven&apos;t rated here has a face outlined from your BGG rating, read against your own average there (kept between {AVERAGE_RANGE[0]}{" "}
      and {AVERAGE_RANGE[1]}, and {TYPICAL_AVERAGE} until you&apos;ve rated {OWN_AVERAGE_FROM}): {SENTIMENT_LABEL.love.emoji} from{" "}
      {points(at("love"))} above it, {SENTIMENT_LABEL.like.emoji} from {points(at("like"))} below, {SENTIMENT_LABEL.meh.emoji} from{" "}
      {points(at("meh"))} below, and {SENTIMENT_LABEL.nope.emoji} under that. With an average of {TYPICAL_AVERAGE}:{" "}
      {SENTIMENT_LABEL.love.emoji} from {example("love")}, {SENTIMENT_LABEL.like.emoji} from {example("like")}, {SENTIMENT_LABEL.meh.emoji} from{" "}
      {example("meh")}, {SENTIMENT_LABEL.nope.emoji} below {example("meh")}. Nothing counts as a rating until you tap it, or
      review them all in one list (<em>Your BGG ratings suggest…</em> on Rate games), where you can change or skip any before rating them together. Until then a BGG rating still counts toward your taste and stands in for a rating in the planner.
    </>
  );
}
