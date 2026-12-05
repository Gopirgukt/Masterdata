-- When each profile was shared with the company (2026-12-05), for the Monthly
-- KPIs' "profiles considered". The sheets have no share date, and Google
-- doesn't expose a sheet's cell-by-cell edit history, so:
--  * from now on: stamped the day the sync first sees the profile as shared
--    ("Shared with the company" = Yes, or the row appears in the Company Sheet);
--  * before that: filled once by scripts/backfill-shared-on.ts from the
--    Company Sheets' batches (blank row between batches; a batch is dated by
--    its candidates' latest tech interview).
alter table candidates add column if not exists shared_on date;

create or replace function stamp_shared() returns trigger language plpgsql as $$
begin
  if coalesce(new.shared_to_company, false)
     and new.shared_on is null
     and (tg_op = 'INSERT' or not coalesce(old.shared_to_company, false)) then
    new.shared_on := (now() at time zone 'Asia/Kolkata')::date;
  end if;
  return new;
end $$;

drop trigger if exists candidates_stamp_shared on candidates;
create trigger candidates_stamp_shared before insert or update of shared_to_company on candidates
  for each row execute function stamp_shared();

-- Check: should show "ok"
select case when exists (select 1 from information_schema.columns where table_name = 'candidates' and column_name = 'shared_on') then 'ok' else 'missing' end as shared_on_column;
