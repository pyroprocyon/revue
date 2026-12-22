-- The address waiting to be confirmed lives only on its code's row, so an address nobody confirms goes with that row.
set local lock_timeout = '2s';
alter table auth_challenges
    add column email varchar(254),
    add column failed_attempts integer not null default 0,
    add column sent_at timestamptz,
    add constraint auth_challenges_email check ((purpose = 'VERIFY_EMAIL') = (email is not null)),
    add constraint auth_challenges_failed_attempts check (failed_attempts between 0 and 5);
