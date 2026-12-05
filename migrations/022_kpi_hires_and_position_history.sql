-- Monthly KPIs (2026-12-05).
--
-- 1. hires: confirmed placements, entered by the team. The sheets have a
--    "Hired Status" but no hire/joining date, and many hires never get marked
--    there at all (of November's 8 hires, 3 were marked, 2 weren't, 3 weren't
--    in any synced sheet) — so placements, company conversion and dated
--    position closures come from this list. Each row is checked against the
--    synced sheets on the KPI page ("sheet not updated" remarks).
create table if not exists hires (
  id uuid primary key default gen_random_uuid(),
  hire_month text not null check (hire_month ~ '^\d{4}-\d{2}$'),   -- month the hire was confirmed, e.g. 2026-11
  hire_date date,                                                   -- exact date, when known
  candidate_name text not null check (length(candidate_name) between 1 and 200),
  phone text,
  email text,
  company_name text not null check (length(company_name) between 1 and 200),
  company_id uuid references companies(id) on delete set null,      -- matched to a synced company when possible
  position text,
  recruiter text,          -- who screened / owned the candidate ("No" in the sheet → empty)
  interviewer text,        -- who took the technical interview
  remarks text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hires_month_idx on hires (hire_month);
alter table hires enable row level security;  -- server-only, like the other team tables

-- 2. Position (JD) status history. job_openings is a full-replace mirror of
--    the master sheet's Main tab, so a status change overwrote the old status
--    with no date. The Main-tab sync now appends a row here whenever a JD's
--    status changes, so a month's closures can be dated from then on.
create table if not exists job_opening_status_history (
  id uuid primary key default gen_random_uuid(),
  position_key text not null,          -- normalized company | JD No | role
  company_name text not null,
  jd_no text,
  role text,
  status text,
  observed_at timestamptz not null default now(),
  first_snapshot boolean not null default false   -- true = state when tracking began, not an actual change
);
create index if not exists job_opening_status_history_key_idx on job_opening_status_history (position_key, observed_at);
alter table job_opening_status_history enable row level security;
