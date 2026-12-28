-- Render keeps the old release serving while this runs. Adding columns blocks reads and writes of these counts, so a busy
-- table fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

-- Erasing a card deletes its review logs, the only other place that holds its ratings. Ratings erased before this
-- release are unknown, so a day can have cards started and no ratings.
alter table kept_card_counts
    add column ratings integer not null default 0 check (ratings >= 0),
    add column good_or_easy integer not null default 0,
    add check (good_or_easy between 0 and ratings);
