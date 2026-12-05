-- Monthly KPIs, accurate dates (2026-12-05). Database triggers, so they work
-- whichever sync (internal sheet or the client's Company Sheet) writes the
-- status, with no app deploy needed.

-- 1. When a candidate's Hired Status becomes "Hired", stamp the time, and add
--    the hire to the Hires list in that month (unless it's already listed).
--    Marked Hired in November → counted as a November hire. The date can be
--    corrected by hand in the Hires list.
alter table candidates add column if not exists hired_marked_at timestamptz;
alter table hires add column if not exists source text not null default 'manual' check (source in ('manual', 'sheet'));
alter table hires add column if not exists candidate_id uuid references candidates(id) on delete set null;

create or replace function stamp_hired() returns trigger language plpgsql as $$
begin
  if lower(trim(coalesce(new.hired_status, ''))) = 'hired' then
    if tg_op = 'INSERT' or lower(trim(coalesce(old.hired_status, ''))) <> 'hired' then
      new.hired_marked_at := now();
    end if;
  else
    new.hired_marked_at := null;
  end if;
  return new;
end $$;

create or replace function list_sheet_hire() returns trigger language plpgsql as $$
declare
  ist date := (now() at time zone 'Asia/Kolkata')::date;
  digits text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 10);
begin
  if new.hired_marked_at is null or (tg_op = 'UPDATE' and old.hired_marked_at is not distinct from new.hired_marked_at) then
    return new;
  end if;
  if exists (
    select 1 from hires h
    where h.candidate_id = new.id
       or (digits <> '' and right(regexp_replace(coalesce(h.phone, ''), '\D', '', 'g'), 10) = digits and h.company_id = new.company_id)
  ) then
    return new;
  end if;
  insert into hires (hire_month, hire_date, candidate_name, phone, company_name, company_id, position, recruiter, interviewer, remarks, created_by, source, candidate_id)
  select to_char(ist, 'YYYY-MM'), ist, coalesce(new.name, '?'), new.phone, c.name, new.company_id, new.job_role,
         new.call_done_by, new.tech_screening_taken_by, null, 'Sheet (automatic)', 'sheet', new.id
  from companies c where c.id = new.company_id;
  return new;
end $$;

drop trigger if exists candidates_stamp_hired on candidates;
create trigger candidates_stamp_hired before insert or update of hired_status on candidates
  for each row execute function stamp_hired();
drop trigger if exists candidates_list_sheet_hire on candidates;
create trigger candidates_list_sheet_hire after insert or update of hired_status on candidates
  for each row execute function list_sheet_hire();

-- 2. Position closure dates set by hand (KPI page). Wins over everything
--    else, so a closure can always be put in the right month.
create table if not exists position_closures (
  position_key text primary key,
  company_name text not null,
  jd_no text,
  role text,
  closed_on date not null,
  outcome text not null check (outcome in ('fulfilled', 'closed_no_hire')),
  updated_by text not null,
  updated_at timestamptz not null default now()
);
alter table position_closures enable row level security;

-- 3. Position status history by trigger instead of app code: the Main-tab
--    sync replaces job_openings every run, so each inserted JD is compared
--    with its last recorded status and a row is added when it changed.
--    Starts with today's statuses as the baseline.
alter table job_opening_status_history alter column position_key drop not null;
insert into job_opening_status_history (company_name, jd_no, role, status, first_snapshot)
  select company_name, jd_no, role, status, true from job_openings
  where not exists (select 1 from job_opening_status_history);

create or replace function record_jd_status() returns trigger language plpgsql as $$
declare
  last_status text;
  seen boolean;
begin
  select true, h.status into seen, last_status from job_opening_status_history h
  where h.company_name = new.company_name and h.jd_no is not distinct from new.jd_no and h.role is not distinct from new.role
  order by h.observed_at desc limit 1;
  if seen is null or last_status is distinct from new.status then
    insert into job_opening_status_history (company_name, jd_no, role, status, first_snapshot)
    values (new.company_name, new.jd_no, new.role, new.status, false);
  end if;
  return new;
end $$;

drop trigger if exists job_openings_record_status on job_openings;
create trigger job_openings_record_status after insert on job_openings
  for each row execute function record_jd_status();
