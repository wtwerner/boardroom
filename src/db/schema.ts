import { sql } from "drizzle-orm";
import type { RepeatChanges, RepeatRule } from "@/lib/repeat";
import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
import { ACCESS, DATE_ANSWERS, LINK_KINDS, type MeepleColor, NIGHTS, OUTCOMES, REPEATS, RSVP_STATUSES, SENTIMENTS, TIERS } from "./enums";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`)
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Better Auth tables (shape required by the drizzle adapter)
// ---------------------------------------------------------------------------

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  discordId: text("discord_id").unique(),
  bggUsername: text("bgg_username"),
  /** When their BGG collection last came in, so each tick syncs the stalest first */
  bggSyncedAt: integer("bgg_synced_at", { mode: "timestamp_ms" }),
  /** Their Board Game Arena name, so the others can find them there */
  bgaUsername: text("bga_username"),
  /** BGA Premium: they can open tables for Premium games */
  bgaPremium: integer("bga_premium", { mode: "boolean" }).notNull().default(false),
  /** When they saved the name the group sees, the first step of getting set up. Until then it's their Discord name */
  nameChosenAt: integer("name_chosen_at", { mode: "timestamp_ms" }),
  /** Can change the group's settings and make other members admins. While nobody is one, everyone can */
  isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
  /** A member of the core group, or a casual account that only sees the casual night (ACCESS) */
  access: text("access", { enum: ACCESS }).notNull().default("member"),
  /** Wants emails about events, on a site that sends them, to a confirmed address (reach.ts) */
  emailUpdates: integer("email_updates", { mode: "boolean" }).notNull().default(true),
  /** Someone Discord reaches who wants emails about events as well */
  emailToo: integer("email_too", { mode: "boolean" }).notNull().default(false),
  ...timestamps,
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  token: text("token").notNull().unique(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  ...timestamps,
});

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
  scope: text("scope"),
  password: text("password"),
  ...timestamps,
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  ...timestamps,
});

/** How often each address has tried to sign in, so passwords can't be guessed quickly (Better Auth) */
export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

/**
 * A link that lets someone in without Discord (account-store.ts): an invite, a new password, or
 * confirming an email. Only a hash of its token is kept, so the table alone opens nothing.
 */
export const accessLink = sqliteTable("access_link", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: LINK_KINDS }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** Invites: what whoever uses it becomes */
  access: text("access", { enum: ACCESS }),
  /** Invites: who it's for, as whoever made it put it */
  label: text("label"),
  /** Invites: works for one person, rather than everyone in the group's chat */
  once: integer("once", { mode: "boolean" }).notNull().default(true),
  /** Invites: the player in past plays they are */
  playerId: integer("player_id").references(() => player.id, { onDelete: "set null" }),
  /** Passwords and emails: whose */
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  /** Emails: the address it confirms */
  email: text("email"),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  uses: integer("uses").notNull().default(0),
  /** Turned off by an admin, or replaced by a newer one */
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Games & collections (BGG)
// ---------------------------------------------------------------------------

/** One row per BGG "thing". `id` is the BGG object id. */
export const game = sqliteTable("game", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  year: integer("year"),
  thumbnail: text("thumbnail"),
  image: text("image"),
  minPlayers: integer("min_players"),
  maxPlayers: integer("max_players"),
  /** Player counts the BGG community voted "Best" */
  bestPlayers: text("best_players", { mode: "json" }).$type<number[]>(),
  /** Player counts most of BGG's voters say not to play it at; null until read from BGG */
  notRecommendedPlayers: text("not_recommended_players", { mode: "json" }).$type<number[]>(),
  minPlaytime: integer("min_playtime"),
  maxPlaytime: integer("max_playtime"),
  weight: real("weight"),
  bggRating: real("bgg_rating"),
  bggRank: integer("bgg_rank"),
  categories: text("categories", { mode: "json" }).$type<string[]>(),
  mechanics: text("mechanics", { mode: "json" }).$type<string[]>(),
  /**
   * BGG's reimplementation links, either way: Citadels (2016) and Citadels (2000) list each other.
   * Null until its details are next fetched. See editions.ts.
   */
  implementations: text("implementations", { mode: "json" }).$type<number[]>(),
  /**
   * The BGG compilations it's in, such as a big box or special edition with the game inside
   * (Castles of Burgundy's 2019 big box and Special Edition). Null until its details are next fetched.
   */
  containedIn: text("contained_in", { mode: "json" }).$type<number[]>(),
  description: text("description"),
  /** Who designed it, from BGG. Null until its details are next fetched */
  designers: text("designers", { mode: "json" }).$type<string[]>(),
  /** BGG's families: themes, series and the like ("Theme: Trains", "Game: Catan"). Null until its details are next fetched */
  families: text("families", { mode: "json" }).$type<string[]>(),
  /** BGG's Bayesian average: its rating pulled toward 5.5 when few have rated it, so a new game's fans don't oversell it */
  bggBayes: real("bgg_bayes"),
  /** Its place in BGG's crowd taste (crowd.ts): games the same people rate highly point the same way. Null until enough sampled raters have rated it */
  crowdVector: text("crowd_vector", { mode: "json" }).$type<number[]>(),
  /** How many sampled BGG raters the crowd vector rests on */
  crowdRaters: integer("crowd_raters"),
  /** Set by hand to rank it with the other tier's games; null means its BGG weight decides (see tier.ts) */
  tier: text("tier", { enum: TIERS }),
  /** Rules, teach videos, player aids the group added for learning it, kept for every night it's played */
  prepLinks: text("prep_links", { mode: "json" }).$type<PrepLink[]>().notNull().default([]),
  /** When we last pulled full details from /thing */
  detailsFetchedAt: integer("details_fetched_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

export const collectionItem = sqliteTable(
  "collection_item",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: integer("game_id")
      .notNull()
      .references(() => game.id, { onDelete: "cascade" }),
    own: integer("own", { mode: "boolean" }).notNull().default(false),
    wishlist: integer("wishlist", { mode: "boolean" }).notNull().default(false),
    wantToPlay: integer("want_to_play", { mode: "boolean" }).notNull().default(false),
    prevOwned: integer("prev_owned", { mode: "boolean" }).notNull().default(false),
    /** The user's personal BGG rating (1-10) */
    bggUserRating: real("bgg_user_rating"),
    /** Plays they've logged on BGG, with the group or anywhere else */
    bggPlays: integer("bgg_plays"),
    /** How much they want a game on their BGG wishlist: 1 must have, 2 love to have, 3 like to have, 4 thinking about it, 5 don't buy */
    wishlistPriority: integer("wishlist_priority"),
    /**
     * When a sync first found them owning it, kept across syncs. Null for what they owned when
     * their first collection came in, or before this was kept: it was on the shelf already
     */
    ownedSince: integer("owned_since", { mode: "timestamp_ms" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.gameId] })],
);

// ---------------------------------------------------------------------------
// People & plays
// ---------------------------------------------------------------------------


/**
 * Anyone who shows up in a play log. Core members link to a `user`;
 * occasional guests just have a name.
 */
export const player = sqliteTable("player", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Lowercased alternate spellings / Discord handles used in play logs */
  aliases: text("aliases", { mode: "json" }).$type<string[]>().notNull().default([]),
  color: text("color").$type<MeepleColor>(),
  /** Used to @-tag them when the app posts a play to Discord */
  discordId: text("discord_id").unique(),
  userId: text("user_id")
    .unique()
    .references(() => user.id, { onDelete: "set null" }),
  /** When someone invited them to the core group's nights (gave them the member role), before they'd signed in */
  welcomedAt: integer("welcomed_at", { mode: "timestamp_ms" }),
  welcomedBy: text("welcomed_by").references(() => user.id, { onDelete: "set null" }),
  /** The secret in their calendar feed's address, made the first time they ask for it (calendar-store.ts) */
  calendarToken: text("calendar_token").unique(),
  ...timestamps,
});

export const play = sqliteTable(
  "play",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gameId: integer("game_id").references(() => game.id, { onDelete: "set null" }),
    /** Name as written in the log — kept so unmatched games can be fixed later */
    gameName: text("game_name").notNull(),
    /** ISO date (YYYY-MM-DD) */
    playedOn: text("played_on").notNull(),
    location: text("location"),
    notes: text("notes"),
    source: text("source", { enum: ["discord", "manual"] }).notNull(),
    /** Which night it was: the core group's, or the casual night with guests (its own Discord channel) */
    night: text("night", { enum: NIGHTS }).notNull().default("core"),
    /** Discord message id (+ index when one message logs several games) */
    sourceRef: text("source_ref").unique(),
    needsReview: integer("needs_review", { mode: "boolean" }).notNull().default(false),
    /**
     * Where it falls in its night's order, once someone moves it. A night's plays sort by this or
     * else their id, so it's one of the night's play ids and a new play goes last.
     */
    position: integer("position"),
    /** How it ended, when the group tracks who won; null until someone says */
    outcome: text("outcome", { enum: OUTCOMES }),
    /**
     * The table it was played at, for an event with tables (event_table). Not a foreign key, which
     * SQLite can't add with ON DELETE to a table that exists: one whose table is gone has none.
     */
    tableId: integer("table_id"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("play_played_on_idx").on(t.playedOn), index("play_game_idx").on(t.gameId)],
);

export const playPlayer = sqliteTable(
  "play_player",
  {
    playId: integer("play_id")
      .notNull()
      .references(() => play.id, { onDelete: "cascade" }),
    playerId: integer("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    /**
     * The name as the log wrote it, when more than one player has it ("Which Lee?"). They're
     * seated as the likeliest until someone says which; null once that's settled.
     */
    ambiguousName: text("ambiguous_name"),
    /** They won it (with play.outcome "won"; everyone, for a co-op win) */
    won: integer("won", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.playId, t.playerId] })],
);

// ---------------------------------------------------------------------------
// Opinions
// ---------------------------------------------------------------------------


export const opinion = sqliteTable(
  "opinion",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: integer("game_id")
      .notNull()
      .references(() => game.id, { onDelete: "cascade" }),
    sentiment: text("sentiment", { enum: SENTIMENTS }),
    /**
     * "Want to play": I'd like this on the table soon, played it or not (the planner
     * works out who'd need it taught). Cleared once they play it.
     */
    wantToPlay: integer("want_to_play", { mode: "boolean" }).notNull().default(false),
    /** When wantToPlay was turned on: only a play from then on clears it, not an old one imported later */
    wantToPlaySince: integer("want_to_play_since", { mode: "timestamp_ms" }),
    /** One of a member's few "I really want this on the table" votes; cleared once they play it */
    mustPlay: integer("must_play", { mode: "boolean" }).notNull().default(false),
    /** When mustPlay was turned on, as for wantToPlaySince */
    mustPlaySince: integer("must_play_since", { mode: "timestamp_ms" }),
    /** "Up for it on BGA". Online plays aren't logged, so nothing clears it. */
    playOnline: integer("play_online", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.gameId] })],
);

/** A user's ordered list of favorites (position 0 = top). */
export const ranking = sqliteTable(
  "ranking",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: integer("game_id")
      .notNull()
      .references(() => game.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.gameId] })],
);

/** A search of the Shelf someone saved under a name: the page's filter as a query (shelf-filter.ts) */
export const savedFilter = sqliteTable(
  "saved_filter",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: text("query").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("saved_filter_user_name").on(t.userId, t.name)],
);

// ---------------------------------------------------------------------------
// Games we don't own yet
// ---------------------------------------------------------------------------

export const suggestion = sqliteTable(
  "suggestion",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    bggId: integer("bgg_id"),
    name: text("name").notNull(),
    year: integer("year"),
    thumbnail: text("thumbnail"),
    reason: text("reason"),
    source: text("source", { enum: ["member"] }).notNull(),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
    /** Unused, always null: kept because columns are only ever added (see CONTRIBUTING.md) */
    forUserId: text("for_user_id").references(() => user.id, { onDelete: "set null" }),
    /** Unused, always null: kept because columns are only ever added */
    night: text("night", { enum: NIGHTS }),
    dismissed: integer("dismissed", { mode: "boolean" }).notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex("suggestion_name_idx").on(t.name)],
);

export const suggestionVote = sqliteTable(
  "suggestion_vote",
  {
    suggestionId: integer("suggestion_id")
      .notNull()
      .references(() => suggestion.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    value: integer("value").notNull(), // +1 or -1
  },
  (t) => [primaryKey({ columns: [t.suggestionId, t.userId] })],
);

// ---------------------------------------------------------------------------
// Planning: upcoming nights, and the games proposed, chosen or brought for each
// ---------------------------------------------------------------------------

/**
 * One core or casual night, upcoming or past: added on the site or with /event in Discord, and
 * posted to its events channel with a thread, or made when plays are logged for a date that
 * has none.
 */
export const gameNight = sqliteTable(
  "game_night",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    night: text("night", { enum: NIGHTS }).notNull(),
    /** Its post in Discord */
    url: text("url"),
    title: text("title").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    /** Its date in the group's time zone (YYYY-MM-DD): plays on this date and kind of night are this night's */
    date: text("date"),
    location: text("location"),
    /** People coming who aren't named, counted by hand */
    guests: integer("guests").notNull().default(0),
    /** Seats, when there's a limit */
    capacity: integer("capacity"),
    /** Cancelled here or in Discord */
    cancelled: integer("cancelled", { mode: "boolean" }).notNull().default(false),
    /**
     * Its date isn't set yet: people say which of its poll's dates work (date_poll). Meanwhile
     * `date` is empty, so no plays are its, and `startsAt` is only the first date offered.
     */
    findingDate: integer("finding_date", { mode: "boolean" }).notNull().default(false),
    /** The channel its post is in, the post, and the post's thread */
    channelId: text("channel_id"),
    messageId: text("message_id"),
    threadId: text("thread_id"),
    /** A copy of its post's card in the thread, whose buttons work there (night-post.ts) */
    threadCardId: text("thread_card_id"),
    /** Its announcement in the group's chat channel, linking to the post (announce-post.ts) */
    announceChannelId: text("announce_channel_id"),
    announceMessageId: text("announce_message_id"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** When its channel got the reminder that it's starting soon; cleared when it moves */
    remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
    /** When whoever made it was asked to log what was played */
    logNudgedAt: integer("log_nudged_at", { mode: "timestamp_ms" }),
    /** After a casual night, when everyone with an account who played was asked to rate the games */
    rateNudgedAt: integer("rate_nudged_at", { mode: "timestamp_ms" }),
    /** Someone said that's everything played: it's over before its time runs out */
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    /** A copy of its log post (what was played) in its thread (log-post.ts) */
    logCopyId: text("log_copy_id"),
    /** It repeats: once it's over, the next one is made (repeat.ts). The kind before custom rules, kept in step for older code */
    repeat: text("repeat", { enum: REPEATS }),
    /** How it repeats (repeat.ts RepeatRule); empty, it's `repeat`'s rule, or it doesn't */
    repeatRule: text("repeat_rule", { mode: "json" }).$type<RepeatRule>(),
    /** Its place in its series, when it was moved from there: the next one follows the series, not the move */
    slotDate: text("slot_date"),
    /** Which of its series it is (1 for the first), for a series that ends after a number of events */
    repeatIndex: integer("repeat_index"),
    /** Dates further on in its series that were skipped or moved, carried to the next one */
    repeatChanges: text("repeat_changes", { mode: "json" }).$type<RepeatChanges>(),
    /** The event made as its next one, so it's made once */
    nextId: integer("next_id"),
    ...timestamps,
  },
  (t) => [index("game_night_starts_idx").on(t.startsAt), index("game_night_date_idx").on(t.night, t.date)],
);

/**
 * Who answered for a night, one row per person: on the site, or with the buttons on its post
 * in Discord. By player, so casual players without accounts can answer too.
 */
export const nightRsvp = sqliteTable(
  "night_rsvp",
  {
    gameNightId: integer("game_night_id")
      .notNull()
      .references(() => gameNight.id, { onDelete: "cascade" }),
    playerId: integer("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    status: text("status", { enum: RSVP_STATUSES }).notNull(),
    /** People they're bringing who aren't named */
    guests: integer("guests").notNull().default(0),
    /** For a long event with tables: when they get there and leave ("15:00", the group's time zone), or empty for the whole time */
    arrives: text("arrives"),
    leaves: text("leaves"),
    via: text("via", { enum: ["site", "discord"] }).notNull(),
    respondedAt: integer("responded_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.gameNightId, t.playerId] })],
);

/**
 * A table at an event, for an event with more than one game on at once or through the day.
 * An event with none is planned as one table, as it always was. Anyone going can add one.
 */
export const eventTable = sqliteTable(
  "event_table",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gameNightId: integer("game_night_id")
      .notNull()
      .references(() => gameNight.id, { onDelete: "cascade" }),
    /** What it's playing; empty while the people at it decide */
    gameId: integer("game_id").references(() => game.id, { onDelete: "set null" }),
    /**
     * When it starts, as a time of day in the group's time zone ("16:00") on the event's date, so it
     * stays put when the event moves; empty when it starts with the event (tables.ts)
     */
    startTime: text("start_time"),
    /** Seats; empty for the game's most players, or no limit without a game */
    seats: integer("seats"),
    /** Who's running it: bringing the game, teaching it, keeping it on time */
    hostId: integer("host_id").references(() => player.id, { onDelete: "set null" }),
    /** A line about it, like "Teaching, new players welcome" */
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("event_table_night_idx").on(t.gameNightId)],
);

/** Who's sitting at a table, in the order they sat: past its seats, they're waiting for one */
export const tableSeat = sqliteTable(
  "table_seat",
  {
    tableId: integer("table_id")
      .notNull()
      .references(() => eventTable.id, { onDelete: "cascade" }),
    playerId: integer("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    satAt: integer("sat_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tableId, t.playerId] })],
);

export type PrepLink = { label: string; url: string };

export const gamePlan = sqliteTable(
  "game_plan",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gameId: integer("game_id")
      .notNull()
      .references(() => game.id, { onDelete: "cascade" }),
    /** Only a play on this night completes it */
    night: text("night", { enum: NIGHTS }).notNull().default("core"),
    /** The night it's for */
    gameNightId: integer("game_night_id").references(() => gameNight.id, { onDelete: "cascade" }),
    /** Core nights: the proposal that was locked in */
    chosen: integer("chosen", { mode: "boolean" }).notNull().default(false),
    /** Casual nights: who's bringing their copy */
    bringerId: text("bringer_id").references(() => user.id, { onDelete: "set null" }),
    /** Casual nights: someone who owns it was asked to bring it and hasn't answered */
    askedId: text("asked_id").references(() => user.id, { onDelete: "set null" }),
    /** No longer used: prep links are the game's (game.prep_links), and were copied there */
    links: text("links", { mode: "json" }).$type<PrepLink[]>().notNull().default([]),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** Set when a play of the game is logged */
    playedAt: integer("played_at", { mode: "timestamp_ms" }),
    ...timestamps,
  },
  (t) => [index("game_plan_game_idx").on(t.gameId), index("game_plan_night_idx").on(t.gameNightId)],
);

/** "I'd play this" for a game proposed for a core night; anyone can back any number */
export const planVote = sqliteTable(
  "plan_vote",
  {
    planId: integer("plan_id")
      .notNull()
      .references(() => gamePlan.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.planId, t.userId] })],
);

/** "I've done my prep" for a plan */
export const planReady = sqliteTable(
  "plan_ready",
  {
    planId: integer("plan_id")
      .notNull()
      .references(() => gamePlan.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.planId, t.userId] })],
);

/**
 * The dates a night might be on, while it's finding one (game_night.finding_date) and after:
 * the dates stay, with everyone's answers, so a date that falls through goes back to them.
 * One per night; a night made with a date gets one when its date first falls through.
 */
export const datePoll = sqliteTable("date_poll", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** Its kind of night, as the night's */
  night: text("night", { enum: NIGHTS }).notNull().default("core"),
  /** The night it's finding a date for; set for every poll since 0007 */
  gameNightId: integer("game_night_id").references(() => gameNight.id, { onDelete: "set null" }),
  /** When the tick found every date had gone by without one set; cleared when a date's added */
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
  /** When every member had answered, and whoever started it was told; cleared when there's something new to answer */
  everyoneAnsweredAt: integer("everyone_answered_at", { mode: "timestamp_ms" }),
  /** When the members who hadn't answered were last nudged in its thread */
  nudgedAt: integer("nudged_at", { mode: "timestamp_ms" }),
  /** When it should be decided by, if whoever started it said: the tick pings them then */
  decideBy: integer("decide_by", { mode: "timestamp_ms" }),
  /** When they were pinged for it; cleared when the date to decide by changes */
  decidePingedAt: integer("decide_pinged_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  /**
   * Unused since 0007, when the night took over a poll's name, place and post. Kept so the
   * site still serving while a deploy migrates doesn't break; drop them in a later release.
   */
  title: text("title"),
  location: text("location"),
  status: text("status").notNull().default("open"),
  channelId: text("channel_id"),
  messageId: text("message_id"),
  threadId: text("thread_id"),
  threadCardId: text("thread_card_id"),
  announceChannelId: text("announce_channel_id"),
  announceMessageId: text("announce_message_id"),
  url: text("url"),
  ...timestamps,
});

/** One date and time a poll offers */
export const datePollOption = sqliteTable(
  "date_poll_option",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pollId: integer("poll_id")
      .notNull()
      .references(() => datePoll.id, { onDelete: "cascade" }),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    /** It was set and then fell through: it stays, with the answers it had, but can't be set again */
    fellThroughAt: integer("fell_through_at", { mode: "timestamp_ms" }),
    ...timestamps,
  },
  (t) => [index("date_poll_option_poll_idx").on(t.pollId)],
);

/** Someone's answer to one of a poll's dates. By player, like answers for a night, so Discord's buttons work without an account. */
export const datePollVote = sqliteTable(
  "date_poll_vote",
  {
    optionId: integer("option_id")
      .notNull()
      .references(() => datePollOption.id, { onDelete: "cascade" }),
    playerId: integer("player_id")
      .notNull()
      .references(() => player.id, { onDelete: "cascade" }),
    answer: text("answer", { enum: DATE_ANSWERS }).notNull().default("yes"),
    votedAt: integer("voted_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.optionId, t.playerId] })],
);

// ---------------------------------------------------------------------------
// Discovery: well-regarded and trending games nobody may own yet, refreshed from BGG
// ---------------------------------------------------------------------------

export const catalogGame = sqliteTable("catalog_game", {
  gameId: integer("game_id")
    .primaryKey()
    .references(() => game.id, { onDelete: "cascade" }),
  source: text("source", { enum: ["hot", "top"] }).notNull(),
  /** Position in BGG's hot list, or in our curated list */
  position: integer("position").notNull(),
  ...timestamps,
});

/** Recent crowdfunded games and campaigns yet to open, for Discover's Coming up. Replaced nightly from BGG; see src/lib/upcoming.ts. */
export const upcomingGame = sqliteTable("upcoming_game", {
  gameId: integer("game_id")
    .primaryKey()
    .references(() => game.id, { onDelete: "cascade" }),
  /** Where it's crowdfunded, as far as BGG says */
  platform: text("platform"),
  /** On the BGG members' list of campaigns that haven't opened yet */
  prelaunch: integer("prelaunch", { mode: "boolean" }).notNull().default(false),
  /** When it opens, as the list gives it: "January 2027", "Q1 2027" */
  launch: text("launch"),
  /** YYYY-MM: the last month that `launch` could mean, after which it must have opened */
  launchUntil: text("launch_until"),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Board Game Arena: which games can be played there, refreshed nightly from its game list
// ---------------------------------------------------------------------------

/**
 * One row per BGA game. Several can share a BGG id (rule variants of one card game),
 * and `bggId` isn't a foreign key: most BGA games aren't in our `game` table.
 */
export const bgaGame = sqliteTable(
  "bga_game",
  {
    id: integer("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    bggId: integer("bgg_id"),
    premium: integer("premium", { mode: "boolean" }).notNull(),
    playerCounts: text("player_counts", { mode: "json" }).$type<number[]>().notNull(),
    averageDuration: integer("average_duration"),
    realtime: integer("realtime", { mode: "boolean" }).notNull(),
    turnBased: integer("turn_based", { mode: "boolean" }).notNull(),
    beta: integer("beta", { mode: "boolean" }).notNull(),
    gamesPlayed: integer("games_played").notNull(),
    ...timestamps,
  },
  (t) => [index("bga_game_bgg_idx").on(t.bggId)],
);

// ---------------------------------------------------------------------------
// Bookkeeping
// ---------------------------------------------------------------------------

/** The group's settings, set by its admins on the site (src/lib/settings.ts). A JSON value per key */
export const setting = sqliteTable("setting", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
  ...timestamps,
});

/**
 * BGG raters sampled for the crowd's taste (crowd.ts): found on a page of one of the group's games'
 * raters. Kept by a hash of their BGG name; the name itself only until their ratings are fetched.
 */
export const crowdRater = sqliteTable("crowd_rater", {
  key: text("key").primaryKey(),
  username: text("username"),
  /** The game whose raters they were found among */
  fromGame: integer("from_game"),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }),
  ...timestamps,
});

/** A sampled BGG rater's rating of a game, 1–10 */
export const crowdRating = sqliteTable(
  "crowd_rating",
  {
    rater: text("rater")
      .notNull()
      .references(() => crowdRater.key, { onDelete: "cascade" }),
    gameId: integer("game_id").notNull(),
    rating: real("rating").notNull(),
  },
  (t) => [primaryKey({ columns: [t.rater, t.gameId] })],
);

/** Games someone said they haven't played, when asked to rate games to sharpen their picks, so they aren't asked again */
export const notPlayed = sqliteTable(
  "not_played",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    gameId: integer("game_id")
      .notNull()
      .references(() => game.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.userId, t.gameId] })],
);

export const syncState = sqliteTable("sync_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  ...timestamps,
});
