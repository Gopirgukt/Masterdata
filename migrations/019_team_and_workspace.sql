-- Dashboard sign-in + roles, and the first "work in the dashboard instead of
-- Google Sheets" pieces (2026-10-12, local sample first).
--
-- Roles (decided with the user): anyone may VIEW the dashboard; only signed-in
-- members may EDIT. admin (Amrutha) creates companies and manages access;
-- editor (recruiters) edit candidate data. All tables here are server-only.

create table if not exists dashboard_members (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  username text not null unique,
  role text not null check (role in ('admin', 'editor')),
  password_hash text not null,            -- scrypt, never the plain password
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
alter table dashboard_members enable row level security;

-- A company run in the dashboard instead of Google Sheets: the sheet syncs
-- skip it, so manual entry and the sync never overwrite each other.
alter table companies add column if not exists managed_in text not null default 'sheets';
alter table companies drop constraint if exists companies_managed_in_check;
alter table companies add constraint companies_managed_in_check check (managed_in in ('sheets', 'dashboard'));

-- JDs for dashboard-managed companies (job_openings is a full-replace mirror
-- of the Main tab, so dashboard JDs can't live there).
create table if not exists company_jds (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  role text not null,
  experience text,
  ctc text,
  openings int,
  location text,
  poc_name text,
  poc_phone text,
  poc_email text,
  recruiter text,                          -- dashboard_members.name it's assigned to
  status text not null default 'Open',
  created_by text not null,
  created_at timestamptz not null default now()
);
alter table company_jds enable row level security;

-- Dashboard-run companies have no Google Sheet, but companies.sheet_id was
-- created NOT NULL (every company used to come from Sheets) — found when the
-- first "New company" from the Workspace failed (2026-10-12). The sync code
-- already treats both as nullable.
alter table companies alter column sheet_id drop not null;
alter table companies alter column sheet_url drop not null;
