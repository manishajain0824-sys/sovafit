-- Community reactions get the same per-user limit as messages, posts, comments and reports
-- (20261128200000_rate_limits.sql). Each reaction added can create a notification for the post or comment author,
-- and taking it back removes it, so tapping a reaction on and off over and over used to re-create that notification
-- without any bound. Now every add counts against the caller: 60 a minute and 1,000 a day, far above what a person
-- tapping through the feed does. Taking a reaction back is never limited (it needs an add first anyway).
--
-- Over the limit raises PT429 'rate_limited' (HTTP 429); the web and phone apps already turn that into "You're going a
-- bit fast" and undo just that tap. Inserts without a signed-in user (the service role) are not limited.
--
-- Triggers fire in name order, so community_reactions_before_insert refuses a stranger (42501) before this counts;
-- a refused insert rolls its hit back anyway.
create trigger rate_limit_community_reactions before insert on public.community_reactions
  for each row execute function private.rate_limit_insert('community_reactions', '60', '1000');
