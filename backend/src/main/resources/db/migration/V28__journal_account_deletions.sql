-- The journal outlives the account it names, because restoring a backup needs it after the account is erased. So user_id
-- has no foreign key. Erasing a restored account again records PURGED twice for one request, so nothing here is unique.
create table account_deletions (
    id bigint generated always as identity primary key,
    user_id uuid not null,
    request_id uuid not null,
    event varchar(10) not null check (event in ('SCHEDULED', 'CANCELLED', 'PURGED')),
    occurred_at timestamptz not null,
    purge_after timestamptz not null
);
