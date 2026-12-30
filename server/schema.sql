CREATE TABLE `rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`expires` integer NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rooms_expiry` ON `rooms` (`expires`);
--> statement-breakpoint
CREATE TABLE `presence` (
	`id` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `presence_expiry` ON `presence` (`expires`);
--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `totals` (
	`id` integer PRIMARY KEY NOT NULL,
	`rounds` integer NOT NULL,
	`elapsed_ms` integer NOT NULL
);

--> statement-breakpoint
CREATE TABLE `leaderboard` (
	`id` integer PRIMARY KEY NOT NULL,
	`player` text NOT NULL,
	`name` text NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`draws` integer DEFAULT 0 NOT NULL,
	`streak` integer DEFAULT 0 NOT NULL,
	`best` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leaderboard_player_unique` ON `leaderboard` (`player`);--> statement-breakpoint
CREATE INDEX `leaderboard_wins` ON `leaderboard` (`wins`,`streak`,`best`);