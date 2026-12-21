-- Run ONLY on a restored database, after quarantine-restored-database.sql and after loading the newest surviving copy of
-- account_deletions. The backup is older than that journal, so each account takes the state of its last journal event.
-- Accounts that the backup doesn't hold are skipped.
BEGIN;

-- Loaded rows keep their IDs without moving the sequence, and the next journal row would then reuse one.
SELECT setval(pg_get_serial_sequence('account_deletions', 'id'), coalesce(max(id), 0) + 1, false)
FROM account_deletions;

CREATE TEMPORARY TABLE last_deletion_events ON COMMIT DROP AS
SELECT DISTINCT ON (user_id) user_id, request_id, event, purge_after
FROM account_deletions
ORDER BY user_id, id DESC;

UPDATE users
SET deletion_request_id = NULL, deletion_requested_at = NULL, purge_after = NULL
FROM last_deletion_events last_event
WHERE last_event.user_id = users.id AND last_event.event = 'CANCELLED';

-- Learners couldn't sign in to cancel while the app was closed, so a waiting account gets a fresh seven days.
UPDATE users
SET deletion_request_id = last_event.request_id, deletion_requested_at = now(), purge_after = now() + interval '7 days'
FROM last_deletion_events last_event
WHERE last_event.user_id = users.id AND last_event.event = 'SCHEDULED';

-- The deadline has passed, so the app erases these accounts again at its next start. Until then nothing reads the request
-- time, and a journal rebuilt from the logs can lack it, so the creation time stands in.
UPDATE users
SET deletion_request_id = last_event.request_id, deletion_requested_at = users.created_at,
    purge_after = last_event.purge_after
FROM last_deletion_events last_event
WHERE last_event.user_id = users.id AND last_event.event = 'PURGED';

COMMIT;
