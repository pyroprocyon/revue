-- Render keeps the old release serving while this runs, and each lock is held until the migration ends. Student requests
-- use these tables in this order: exams, then decks, then cards. The reverse order deadlocked and failed exam saves in a
-- test. A busy table fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

alter table exam_dates add column date_from_link boolean not null default false;

-- Finds a learner's earlier copy of the same deck, so saving again opens it instead of adding another one.
alter table decks add column copied_deck_id bigint;

-- Which card a copy came from, so ratings of the same question can be combined for a whole class. There is no foreign
-- key, because deleting the original must neither fail nor split the group.
alter table cards
    add column copied_card_id bigint,
    add column copied_version integer,
    drop constraint cards_origin_check,
    add constraint cards_origin_check check (origin in ('TYPED', 'IMPORTED', 'COPIED')),
    add constraint cards_copied_from_check check (
        num_nonnulls(copied_card_id, copied_version) = case origin when 'COPIED' then 2 else 0 end
    );

-- The one definition of a link that is on. It is off while its deck is in Recently deleted, and while its owner's
-- account waits for deletion or is suspended.
create view open_deck_links as
select l.deck_id, l.code, l.shows_test, d.owner_id, d.title, u.username as sharer
from deck_links l join decks d on d.id = l.deck_id join users u on u.id = d.owner_id
where l.turned_on and l.taken_down_at is null and d.deletion_id is null
    and u.deletion_request_id is null and u.suspended_at is null and u.username is not null;
