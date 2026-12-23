-- Render keeps the old release serving while this runs. The foreign key briefly blocks writes to users, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

-- Review logs hold the day of each milestone until their cards are erased. Only then is a milestone kept here.
create table ace_milestones (
    user_id uuid not null references users(id) on delete cascade,
    aces integer not null check (aces > 0),
    reached_on date not null,
    primary key (user_id, aces)
);
