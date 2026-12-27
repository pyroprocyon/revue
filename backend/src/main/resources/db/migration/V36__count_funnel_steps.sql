-- The maintainer adds one row for each place where Revue's links are posted. A tag missing here counts as "unknown", and
-- a link without a tag counts as "none".
create table link_tags (
    tag varchar(24) primary key check (tag ~ '^[a-z0-9][a-z0-9-]*$' and tag not in ('none', 'unknown'))
);
insert into link_tags (tag) values ('share');

-- Daily totals only. Nothing here may say who did a step or at what time. An empty reviewer means none.
create table funnel_totals (
    day date not null,
    step varchar(16) not null,
    reviewer text not null,
    tag varchar(24) not null,
    total bigint not null check (total > 0),
    primary key (day, step, reviewer, tag)
);
