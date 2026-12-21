-- Render keeps the old release serving while this runs. Adding a column blocks reads and writes of exams, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

alter table exam_dates add column pause_answered boolean not null default false;
