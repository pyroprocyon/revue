-- The maintainer changes this row by hand, and every signup locks it.
create table signup_settings (
    only_row boolean primary key default true check (only_row),
    account_cap integer not null check (account_cap >= 0),
    paused boolean not null
);
insert into signup_settings (account_cap, paused) values (250, false);
