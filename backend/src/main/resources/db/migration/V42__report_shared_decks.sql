-- Render keeps the old release serving while this runs. A busy table fails the deploy after two seconds, which leaves
-- the old release running.
set local lock_timeout = '2s';

-- The first deck that a copy of a copy comes from. There is no foreign key, as for copied_deck_id.
alter table decks add column original_deck_id bigint;
update decks set original_deck_id = copied_deck_id where copied_deck_id is not null;
create index decks_original on decks(original_deck_id) where original_deck_id is not null;
create index decks_copied on decks(copied_deck_id) where copied_deck_id is not null;
create index cards_copied on cards(copied_card_id) where copied_card_id is not null;

-- paused_at is set by reports and cleared only by a check, so erasing reports never turns a link on.
alter table deck_links
    add column paused_at timestamptz,
    add column checked_version text,
    add column checked_copies integer not null default 0;

-- Changes with everything a visitor or a copy can show.
create function deck_version(deck bigint) returns text language sql stable as $$
    select encode(sha256(convert_to(
        d.title || chr(10) || coalesce(
            (select string_agg(c.id || ':' || c.content_version, ',' order by c.id)
                from cards c where c.deck_id = d.id and c.retired_at is null), ''), 'UTF8')), 'hex')
    from decks d where d.id = deck
$$;

-- Every copy that holds the deck's cards, from copy to copy. An erased deck in between is bridged by the first original
-- and by the cards themselves.
create function deck_copies(deck bigint) returns table (id bigint) language sql stable as $$
    with recursive copies as (
        select d.id from decks d where d.original_deck_id = deck
        union
        select d.id from decks d where d.copied_deck_id = deck
        union
        select c.deck_id from cards c join cards own on own.id = c.copied_card_id where own.deck_id = deck
        union
        select d.id from decks d join copies on d.copied_deck_id = copies.id
    )
    select copies.id from copies where copies.id <> deck
$$;

-- Links that the maintainer keeps off: a deck's own, and those of its copies. Two checks can keep the same copy off, and
-- undoing one leaves the other. deck_links.taken_down_at says the same about a deck's own link, so that the old release
-- doesn't show that deck. The old release does show its copies, and the links that reports paused.
create table kept_off_links (
    deck_id bigint not null references decks(id) on delete cascade,
    kept_off_deck_id bigint not null,
    primary key (deck_id, kept_off_deck_id)
);
create index kept_off_links_cause on kept_off_links(kept_off_deck_id);
insert into kept_off_links (deck_id, kept_off_deck_id)
select deck_id, deck_id from deck_links where taken_down_at is not null;

create or replace view open_deck_links as
select l.deck_id, l.code, l.shows_test, d.owner_id, d.title, u.username as sharer
from deck_links l join decks d on d.id = l.deck_id join users u on u.id = d.owner_id
where l.turned_on and l.taken_down_at is null and l.paused_at is null
    and not exists (select 1 from kept_off_links k where k.deck_id = l.deck_id)
    and d.deletion_id is null and u.deletion_request_id is null and u.suspended_at is null and u.username is not null;

-- One person's report of one deck. reporter_network is scrambled together with the deck, so it can't be followed from
-- deck to deck.
create table deck_reports (
    deck_id bigint not null references decks(id) on delete cascade,
    reporter_id uuid references users(id) on delete cascade,
    reporter_network varchar(64),
    reason varchar(16) not null check (reason in ('INSULTS', 'HARMFUL', 'FAKE', 'NOT_THEIRS', 'WRONG_ANSWERS')),
    deck_version text not null,
    seen boolean not null default false,
    created_at timestamptz not null,
    check (num_nonnulls(reporter_id, reporter_network) = 1),
    unique (deck_id, reporter_id),
    unique (deck_id, reporter_network)
);
create index deck_reports_reporter on deck_reports(reporter_id) where reporter_id is not null;

-- Counts a student's own decks that were kept off. A row outlives the deck, so deleting a deck doesn't lower the count.
create table kept_off_decks (
    deck_id bigint primary key,
    owner_id uuid not null references users(id) on delete cascade,
    kept_off_at timestamptz not null
);
create index kept_off_decks_owner on kept_off_decks(owner_id);
insert into kept_off_decks (deck_id, owner_id, kept_off_at)
select d.id, d.owner_id, l.taken_down_at from deck_links l join decks d on d.id = l.deck_id
where l.taken_down_at is not null;

-- The links in the maintainer's emails. Only a hash of each secret is kept.
create table deck_checks (
    secret_hash varchar(64) primary key,
    deck_id bigint not null references decks(id) on delete cascade,
    expires_at timestamptz not null
);
create index deck_checks_deck on deck_checks(deck_id);

create table deck_check_emails (
    sent_on date primary key
);
