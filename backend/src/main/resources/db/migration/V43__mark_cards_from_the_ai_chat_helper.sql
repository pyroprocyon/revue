-- Render keeps the old release serving while this runs. Changing the rule blocks reads and writes of cards, so a busy
-- table fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

alter table cards
    drop constraint cards_origin_check,
    add constraint cards_origin_check check (origin in ('TYPED', 'IMPORTED', 'COPIED', 'HELPER'));
