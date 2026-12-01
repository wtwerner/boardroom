CREATE TABLE `event_table` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`game_night_id` integer NOT NULL,
	`game_id` integer,
	`start_time` text,
	`seats` integer,
	`host_id` integer,
	`note` text,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`game_night_id`) REFERENCES `game_night`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`game_id`) REFERENCES `game`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`host_id`) REFERENCES `player`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `event_table_night_idx` ON `event_table` (`game_night_id`);--> statement-breakpoint
CREATE TABLE `table_seat` (
	`table_id` integer NOT NULL,
	`player_id` integer NOT NULL,
	`sat_at` integer NOT NULL,
	PRIMARY KEY(`table_id`, `player_id`),
	FOREIGN KEY (`table_id`) REFERENCES `event_table`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `player`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `play` ADD `table_id` integer;