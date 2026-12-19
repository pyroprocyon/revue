-- Render keeps the old release serving while this runs, and each lock is held until the migration ends. Student requests
-- use these tables in this order: exams, then cards, then review logs. In a test with the real schema, the reverse order
-- deadlocked and failed ratings and exam saves. A busy table fails the deploy after two seconds, which leaves the old
-- release running.
set local lock_timeout = '2s';

create table exam_forecasts (
    id bigint generated always as identity primary key,
    user_id uuid not null,
    exam_id uuid not null,
    recorded_at timestamptz not null,
    exam_date date not null,
    days_left integer not null check (days_left >= 0),
    covers text[] not null,
    covered_cards integer not null,
    unstarted_cards integer not null check (unstarted_cards >= 0),
    reviewed_cards integer not null check (reviewed_cards >= 0),
    predicted_recall double precision check (predicted_recall between 0 and 1),
    scheduler_id varchar(100) not null,
    foreign key (user_id, exam_id) references exam_dates(user_id, id) on delete cascade,
    check (unstarted_cards + reviewed_cards <= covered_cards)
);
create index exam_forecasts_exam on exam_forecasts(user_id, exam_id, id);

alter table cards add column origin varchar(10) check (origin in ('TYPED', 'IMPORTED'));

create table practice_reveals (
    id bigint generated always as identity primary key,
    user_id uuid not null references users(id) on delete cascade,
    -- The release before this one doesn't know this table, so its daily cleanup needs the cascade after a rollback.
    card_id bigint not null references cards(id) on delete cascade,
    practiced_at timestamptz not null,
    content_version integer not null check (content_version >= 1),
    outcome varchar(10) not null check (outcome in ('REVEALED', 'SKIPPED')),
    reveal_ms integer check (reveal_ms between 0 and 300000),
    answer_typed boolean,
    check (outcome = 'REVEALED' or (reveal_ms is null and answer_typed is null))
);
create index practice_reveals_learner on practice_reveals(user_id, practiced_at);
create index practice_reveals_card on practice_reveals(card_id, practiced_at);

alter table review_logs
    add column reveal_ms integer check (reveal_ms between 0 and 300000),
    add column rating_ms integer check (rating_ms between 0 and 300000),
    add column answer_typed boolean;
