ALTER TABLE `play` ADD `outcome` text;--> statement-breakpoint
ALTER TABLE `play_player` ADD `won` integer DEFAULT false NOT NULL;