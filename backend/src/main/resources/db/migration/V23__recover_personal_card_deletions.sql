create table card_deletions (
    deck_id bigint not null references decks(id) on delete cascade,
    request_id uuid not null,
    card_ids bigint[] not null check (cardinality(card_ids) between 1 and 5000),
    request_hash bytea not null,
    deleted_at timestamptz not null,
    undo_until timestamptz not null,
    restored_at timestamptz,
    purged_at timestamptz,
    primary key (deck_id, request_id),
    check (restored_at is null or purged_at is null)
);

alter table cards add column deletion_id uuid;
alter table cards
    add constraint cards_deletion_deck_fk foreign key (deck_id, deletion_id) references card_deletions(deck_id, request_id),
    add constraint cards_deletion_requires_personal_retirement
        check (deletion_id is null or (deck_id is not null and retired_at is not null));

create index card_deletions_purge_due on card_deletions(undo_until, deck_id, request_id)
    where restored_at is null and purged_at is null;
create index cards_deletion on cards(deck_id, deletion_id) where deletion_id is not null;
