-- Daily totals only. Nothing here may say who saw an error screen, at what time, at which address or with which error.
create table page_crash_totals (
    day date not null,
    page text not null,
    build varchar(16) not null check (build ~ '^[0-9a-f]{16}$'),
    total bigint not null check (total > 0),
    primary key (day, page, build)
);
