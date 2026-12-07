-- Render keeps the old release serving while this runs. Ratings queue behind the drop while it waits for its lock on
-- schedules, so it stops after two seconds and fails the deploy, which leaves the old release running.
set local lock_timeout = '2s';
drop index schedules_due;
