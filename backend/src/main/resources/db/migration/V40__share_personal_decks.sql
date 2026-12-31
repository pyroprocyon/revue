-- Render keeps the old release serving while this runs. The foreign key briefly blocks writes to decks, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

-- A deck's public link. Turning the link off keeps its code, so links already posted in a chat work again later.
-- Only the maintainer sets taken_down_at, with SQL, and the owner can't turn that link back on.
create table deck_links (
    deck_id bigint primary key references decks(id) on delete cascade,
    code varchar(8) not null unique check (code ~ '^[a-z0-9]{8}$'),
    turned_on boolean not null,
    shows_test boolean not null,
    taken_down_at timestamptz,
    created_at timestamptz not null,
    updated_at timestamptz not null
);

insert into link_tags (tag) values ('deck');
