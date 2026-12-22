-- Run ONLY on a restored database, after apply-account-deletion-journal.sql and before the app starts.
-- Quarantine closed every account. This puts back the sign-in details that the operator collected in
-- restored_sign_in_details. An account without a row there stays closed.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM restored_sign_in_details) THEN
        RAISE EXCEPTION 'restored_sign_in_details is empty, so every account stays closed';
    END IF;
    IF EXISTS (SELECT FROM users WHERE NOT credential_reset_required) THEN
        RAISE EXCEPTION 'an account is still open, so run quarantine-restored-database.sql first';
    END IF;
    IF EXISTS (SELECT FROM restored_sign_in_details GROUP BY id HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'restored_sign_in_details lists an account twice, so remove the wrong row first';
    END IF;
END
$$;

-- An account from before usernames has no other sign-in name, so it keeps its address when the row holds none.
UPDATE users
SET password_hash = details.password_hash, credential_reset_required = details.credential_reset_required,
    suspended_at = details.suspended_at,
    email = coalesce(details.email, CASE WHEN users.username IS NULL THEN users.email END),
    email_verified_at = details.email_verified_at
FROM restored_sign_in_details details
WHERE details.id = users.id;

SELECT count(*) FILTER (WHERE details.id = users.id) AS rows_copied,
    count(*) FILTER (WHERE users.id IS NULL) AS rows_without_account,
    count(*) FILTER (WHERE details.id IS NULL) AS accounts_without_row,
    count(*) FILTER (
        WHERE details.id = users.id AND NOT details.credential_reset_required AND details.suspended_at IS NULL
    ) AS open_rows_copied,
    count(*) FILTER (WHERE NOT users.credential_reset_required AND users.suspended_at IS NULL) AS open_accounts
FROM users FULL JOIN restored_sign_in_details details ON details.id = users.id;

DROP TABLE restored_sign_in_details;

COMMIT;
