-- Render keeps the old release serving while this runs. The foreign keys briefly block writes to users, decks and
-- sets, so a busy table fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

create table exam_dates (
    user_id uuid not null references users(id) on delete cascade,
    id uuid not null,
    name text not null check (char_length(name) between 1 and 60),
    exam_date date not null,
    exam_type varchar(10) not null check (exam_type in ('QUIZ', 'EXAM')),
    created_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (user_id, id)
);

create table exam_date_collections (
    user_id uuid not null,
    exam_id uuid not null,
    deck_id bigint references decks(id) on delete cascade,
    -- Not tied to saved_sets: a reviewer removed from the Library keeps its progress, and its exams too.
    set_id bigint references sets(id) on delete cascade,
    foreign key (user_id, exam_id) references exam_dates(user_id, id) on delete cascade,
    check (num_nonnulls(deck_id, set_id) = 1),
    unique (user_id, exam_id, deck_id),
    unique (user_id, exam_id, set_id)
);
create index exam_date_collections_deck on exam_date_collections(deck_id) where deck_id is not null;
create index exam_date_collections_set on exam_date_collections(set_id) where set_id is not null;
