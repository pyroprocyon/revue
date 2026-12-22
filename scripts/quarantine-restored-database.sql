-- Run ONLY on a restored, isolated database BEFORE any app instance can reach it.
-- For a real recovery, fill restored_sign_in_details first, because this script overwrites those details.
-- Recovery keeps all accounts closed until current deletion requests and credential resets are reconciled.
-- Clear REVUE_PILOT_INVITE_CODE during recovery. Set a fresh code before reopening pilot signup.
-- The shared invite code is configured outside the database, so this script cannot rotate it.
-- Recovery emails go too, because the backup can hold an address that its learner has since replaced. An account from
-- before usernames keeps its address, because it has no other sign-in name.
-- Deletion deadlines move 100 years ahead, because the app erases overdue accounts at startup and the backup can hold a
-- request that its learner has since cancelled. apply-account-deletion-journal.sql sets the right deadlines.
BEGIN;
DELETE FROM spring_session;
DELETE FROM auth_challenges;
UPDATE signup_invites SET revoked_at = clock_timestamp() WHERE revoked_at IS NULL;
UPDATE users SET credential_version = credential_version + 1, credential_reset_required = true;
UPDATE users SET email = NULL, email_verified_at = NULL WHERE username IS NOT NULL;
UPDATE users SET purge_after = purge_after + interval '100 years' WHERE purge_after IS NOT NULL;
COMMIT;
