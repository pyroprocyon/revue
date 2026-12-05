-- Run ONLY on a restored, isolated database BEFORE any app instance can reach it.
-- Recovery keeps all accounts closed until current deletion requests and credential resets are reconciled.
-- Clear REVUE_PILOT_INVITE_CODE during recovery. Set a fresh code before reopening pilot signup.
-- The shared invite code is configured outside the database, so this script cannot rotate it.
BEGIN;
DELETE FROM spring_session;
DELETE FROM auth_challenges;
UPDATE signup_invites SET revoked_at = clock_timestamp() WHERE revoked_at IS NULL;
UPDATE users SET credential_version = credential_version + 1, credential_reset_required = true;
COMMIT;
