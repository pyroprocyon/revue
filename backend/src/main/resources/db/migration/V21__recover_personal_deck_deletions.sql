create table deck_deletions (
    owner_id uuid not null references users(id) on delete cascade,
    request_id uuid not null,
    deck_ids bigint[] not null check (cardinality(deck_ids) between 1 and 50),
    request_hash bytea not null,
    undo_until timestamptz not null,
    restored_at timestamptz,
    purged_at timestamptz,
    primary key (owner_id, request_id),
    check (restored_at is null or purged_at is null)
);

alter table decks add column deletion_id uuid;
alter table decks add constraint decks_deletion_owner_fk
    foreign key (owner_id, deletion_id) references deck_deletions(owner_id, request_id);

create index deck_deletions_owner_pending on deck_deletions(owner_id, undo_until)
    where restored_at is null and purged_at is null;
create index deck_deletions_purge_due on deck_deletions(undo_until, owner_id, request_id)
    where restored_at is null and purged_at is null;
create index decks_deletion on decks(owner_id, deletion_id) where deletion_id is not null;
