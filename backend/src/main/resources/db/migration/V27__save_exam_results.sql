-- Render keeps the old release serving while this runs. Adding columns blocks reads and writes of exams, so a busy table
-- fails the deploy after two seconds, which leaves the old release running.
set local lock_timeout = '2s';

alter table exam_dates
    add column result_feel varchar(10) check (result_feel in ('BADLY', 'NOT_WELL', 'WELL', 'VERY_WELL')),
    add column result_score numeric(6, 2),
    add column result_total numeric(6, 2) check (result_total > 0),
    add column result_score_kind varchar(10) check (result_score_kind in ('POINTS', 'PERCENT')),
    add column result_at timestamptz,
    add column result_notice_version varchar(100),
    add column result_ask_after date,
    add check (result_score between 0 and result_total),
    add check (num_nonnulls(result_score, result_total, result_score_kind) in (0, 3)),
    add check (result_score_kind <> 'PERCENT' or result_total = 100),
    add check (result_feel is not null or num_nonnulls(result_score, result_at, result_notice_version) = 0),
    add check (result_feel is null or result_at is not null);
