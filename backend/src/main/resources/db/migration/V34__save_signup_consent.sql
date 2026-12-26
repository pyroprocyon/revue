-- Render keeps the old release serving while this runs. Changing the table briefly blocks reads and writes of users, so a
-- busy table fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

alter table users
    add column signup_consent_version varchar(10),
    add constraint users_signup_consent check (
        signup_consent_version is null or privacy_notice_version is not null
    );
