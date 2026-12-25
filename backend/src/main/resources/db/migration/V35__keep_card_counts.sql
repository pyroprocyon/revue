-- Render keeps the old release serving while this runs. The foreign key briefly blocks writes to users, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

-- Review logs hold the day a card was started and became an Ace, until the card is erased. Only then are erased cards
-- added up here, so these counts never go down. Earlier releases kept only ace_milestones.
create table kept_card_counts (
    user_id uuid not null references users(id) on delete cascade,
    day date not null,
    started integer not null check (started >= 0),
    aces integer not null check (aces >= 0),
    primary key (user_id, day)
);
