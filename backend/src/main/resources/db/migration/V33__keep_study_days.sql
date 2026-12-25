-- Render keeps the old release serving while this runs. The foreign key briefly blocks writes to users, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

-- Review logs hold the study days until their cards are erased. Only then are the days kept here.
create table kept_study_days (
    user_id uuid not null references users(id) on delete cascade,
    day date not null,
    primary key (user_id, day)
);
