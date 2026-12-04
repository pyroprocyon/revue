alter table deck_deletions add column deleted_at timestamptz;
update deck_deletions set deleted_at = undo_until - interval '60 seconds';
alter table deck_deletions
    alter column deleted_at set default clock_timestamp(),
    alter column deleted_at set not null;
