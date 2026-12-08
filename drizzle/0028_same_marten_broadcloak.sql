ALTER TABLE `game_night` ADD `repeat_rule` text;--> statement-breakpoint
ALTER TABLE `game_night` ADD `slot_date` text;--> statement-breakpoint
ALTER TABLE `game_night` ADD `repeat_index` integer;--> statement-breakpoint
ALTER TABLE `game_night` ADD `repeat_changes` text;--> statement-breakpoint
UPDATE `game_night` SET `repeat_rule` = CASE `repeat` WHEN 'weekly' THEN '{"every":1,"unit":"week"}' WHEN 'biweekly' THEN '{"every":2,"unit":"week"}' WHEN 'monthly' THEN '{"every":1,"unit":"month","monthBy":"weekday"}' END WHERE `repeat` IS NOT NULL AND `repeat_rule` IS NULL;