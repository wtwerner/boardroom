-- Claude's picks are gone. One someone wanted stays on the buy list, as theirs (as Want it does for a new game), without Claude's reason
UPDATE `suggestion` SET
  `source` = 'member',
  `added_by` = (SELECT `user_id` FROM `suggestion_vote` WHERE `suggestion_id` = `suggestion`.`id` AND `value` = 1 ORDER BY `rowid` LIMIT 1),
  `reason` = NULL,
  `for_user_id` = NULL,
  `night` = NULL
WHERE `source` = 'ai' AND EXISTS (SELECT 1 FROM `suggestion_vote` WHERE `suggestion_id` = `suggestion`.`id` AND `value` = 1);
--> statement-breakpoint
-- The rest were only ever on Claude's lists
DELETE FROM `suggestion_vote` WHERE `suggestion_id` IN (SELECT `id` FROM `suggestion` WHERE `source` = 'ai');
--> statement-breakpoint
DELETE FROM `suggestion` WHERE `source` = 'ai';
--> statement-breakpoint
-- Its settings and each person's daily count of asks
DELETE FROM `setting` WHERE `key` IN ('claude', 'claudeIdeasPerDay');
--> statement-breakpoint
DELETE FROM `sync_state` WHERE `key` LIKE 'claude-ideas:%';
