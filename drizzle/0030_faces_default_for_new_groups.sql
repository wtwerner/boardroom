-- Faces are now the default for "Show each guess as". A group already running keeps the chance it beats
-- their average, which it's used to; one that already picked faces keeps its choice. A new site's database
-- has no accounts yet when its migrations run, so nothing is saved and it starts on faces.
INSERT OR IGNORE INTO `setting` (`key`, `value`) SELECT 'guessShown', '"average"' WHERE EXISTS (SELECT 1 FROM `user`);
