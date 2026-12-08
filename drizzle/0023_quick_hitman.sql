CREATE TABLE `crowd_rater` (
	`key` text PRIMARY KEY NOT NULL,
	`username` text,
	`from_game` integer,
	`fetched_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `crowd_rating` (
	`rater` text NOT NULL,
	`game_id` integer NOT NULL,
	`rating` real NOT NULL,
	PRIMARY KEY(`rater`, `game_id`),
	FOREIGN KEY (`rater`) REFERENCES `crowd_rater`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `not_played` (
	`user_id` text NOT NULL,
	`game_id` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `game_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`game_id`) REFERENCES `game`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `game` ADD `crowd_vector` text;--> statement-breakpoint
ALTER TABLE `game` ADD `crowd_raters` integer;