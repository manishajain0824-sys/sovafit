-- The one switch for the join consent (Terms, Privacy Policy and the health data box): website and phone. OFF as it
-- ships: no sentence, link or box, and the website saves no agreement. It goes on only after the lawyer's words and the
-- owner's yes:
--      update public.app_config set join_consent_enabled = true;
-- No new grant or policy: app_config is readable by everyone, signed in or not (the phone asks before anyone signs in),
-- and only our server or an admin in the SQL editor can change it.
-- The functions that save an agreement (20261224200000_user_agreements.sql) don't look at it: it decides what a screen
-- shows, and a screen saves only what it showed.

set local lock_timeout = '5s';

alter table public.app_config add column join_consent_enabled boolean not null default false;
comment on column public.app_config.join_consent_enabled is
  'Join consent: the website and the phone show the terms and record who agreed. Off until the texts are approved.';
