"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { currentMember, requireMember } from "@/lib/auth/session";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { parseTable } from "@/lib/parseTable";
import {
  companyResolver,
  computeKpis,
  personName,
  positionCategory,
  positionKey,
  type Filters,
  type KCandidate,
  type KClosure,
  type KCompany,
  type KHire,
  type KHistory,
  type KJd,
  type KpiResult,
} from "@/lib/kpi/compute";

// Monthly KPIs page + its Hires list (2026-12-05). Hires are entered by the
// team (migration 022): the sheets have no hire date and often aren't updated,
// so this list is what placements and closures are counted from.

const NEEDS_MIGRATION = "A database step is pending: run migrations/022 and 023 in the Supabase SQL editor.";

async function loadData() {
  const supabase = createAdminClient();
  const cols = "id, company_id, name, phone, sourced_date, call_date, call_done_by, call_status, tech_screening_date, tech_screening_taken_by, tech_status, shared_to_company, hired_status, hired_marked_at, job_role";
  // shared_on comes with migration 024; without it, fall back to the rest.
  const probe = await supabase.from("candidates").select("shared_on").limit(1);
  const select = probe.error ? cols : `${cols}, shared_on`;
  const candidates = await fetchAllRows<KCandidate>((s, e) => supabase.from("candidates").select(select).range(s, e));
  const { data: companies } = await supabase.from("companies").select("id, name");
  const { data: jds } = await supabase.from("job_openings").select("company_name, jd_no, role, openings, requested_date, status");
  const hiresRes = await supabase.from("hires").select("*").order("created_at");
  const historyRes = await supabase.from("job_opening_status_history").select("company_name, jd_no, role, status, observed_at, first_snapshot");
  const closuresRes = await supabase.from("position_closures").select("position_key, closed_on, outcome");
  return {
    candidates,
    companies: (companies ?? []) as KCompany[],
    jds: (jds ?? []) as KJd[],
    hires: (hiresRes.data ?? []) as KHire[],
    history: (historyRes.data ?? []) as KHistory[],
    closures: (closuresRes.data ?? []) as KClosure[],
    ready: !hiresRes.error && !historyRes.error && !closuresRes.error,
  };
}

/** The four KPIs (PSM + overall) for a month, plus the month's hires with their sheet checks. */
export async function getKpiAction(month: string, filters: Filters = {}): Promise<{ result: KpiResult; ready: boolean; canEdit: boolean } | { error: string }> {
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Pick a month." };
  const me = await currentMember();
  const data = await loadData();
  const result = computeKpis({ month, ...data, filters });
  if (!me) {
    // Contact details are for the team only.
    for (const hc of result.quality.hireChecks) hc.hire = { ...hc.hire, phone: null, email: null };
    for (const p of [...result.overall.placements, ...result.psm.placements]) p.hire = { ...p.hire, phone: null, email: null };
  }
  return { result, ready: data.ready, canEdit: !!me };
}

// ---- Hires list (manual entry) ----

export type HireField = "candidate_name" | "phone" | "email" | "company_name" | "position" | "recruiter" | "interviewer" | "hire_month" | "hire_date" | "remarks";
const FIELDS: HireField[] = ["candidate_name", "phone", "email", "company_name", "position", "recruiter", "interviewer", "hire_month", "hire_date", "remarks"];

function clean(field: HireField, raw: string): { value: string | null } | { error: string } {
  const v = raw.replace(/\s+/g, " ").trim();
  if (field === "candidate_name" && !v) return { error: "Enter the candidate's name." };
  if (field === "company_name" && !v) return { error: "Enter the company." };
  if (field === "hire_month") return /^\d{4}-\d{2}$/.test(v) ? { value: v } : { error: "Hire month like 2026-11." };
  if (!v) return { value: null };
  if (v.length > 500) return { error: "That's too long." };
  if (field === "hire_date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: "Hire date like 2026-11-14." };
  if (field === "email" && !/^\S+@\S+\.\S+$/.test(v)) return { error: "That doesn't look like an email address." };
  // Same person, one spelling ("Gopi" → "Gopichand"); "No" means nobody.
  if (field === "recruiter" || field === "interviewer") return { value: personName(v) };
  return { value: v };
}

async function companyIdFor(name: string): Promise<string | null> {
  const { data } = await createAdminClient().from("companies").select("id, name");
  return companyResolver((data ?? []) as KCompany[])(name)?.id ?? null;
}

export async function addHireAction(input: Partial<Record<HireField, string>>): Promise<{ error?: string }> {
  const me = await requireMember();
  if ("error" in me) return me;
  const row: Record<string, unknown> = { created_by: me.name };
  for (const f of FIELDS) {
    const r = clean(f, input[f] ?? "");
    if ("error" in r) return r;
    row[f] = r.value;
  }
  row.company_id = await companyIdFor(String(row.company_name));
  const { error } = await createAdminClient().from("hires").insert(row);
  if (error) return { error: error.message.includes("hires") ? NEEDS_MIGRATION : "Couldn't save." };
  return {};
}

export async function updateHireCellAction(id: string, field: HireField, raw: string): Promise<{ error?: string }> {
  const me = await requireMember();
  if ("error" in me) return me;
  if (!FIELDS.includes(field)) return { error: "Unknown column." };
  const r = clean(field, raw);
  if ("error" in r) return r;
  const update: Record<string, unknown> = { [field]: r.value, updated_at: new Date().toISOString() };
  if (field === "company_name") update.company_id = await companyIdFor(String(r.value));
  // A hire counts in the month of its date — changing the date moves it.
  if (field === "hire_date" && r.value) update.hire_month = String(r.value).slice(0, 7);
  const { error } = await createAdminClient().from("hires").update(update).eq("id", id);
  return error ? { error: "Couldn't save." } : {};
}

export async function deleteHireAction(id: string): Promise<{ error?: string }> {
  const me = await requireMember();
  if ("error" in me) return me;
  const { error } = await createAdminClient().from("hires").delete().eq("id", id);
  return error ? { error: "Couldn't delete." } : {};
}

/** Pasted rows in the team's hires-sheet layout: Name, Mobile, Mail ID,
 * Company, Position, Recruiter, Interviewer (a header row is optional; lines
 * like "Nov" are skipped). Rows already in the month (same mobile, or name +
 * company) are skipped. */
export async function importHiresAction(month: string, text: string): Promise<{ error?: string; added?: number; skipped?: number }> {
  const me = await requireMember();
  if ("error" in me) return me;
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Pick a month." };
  const supabase = createAdminClient();
  const { data: existing, error: loadError } = await supabase.from("hires").select("candidate_name, phone, company_name").eq("hire_month", month);
  if (loadError) return { error: NEEDS_MIGRATION };
  const seen = new Set((existing ?? []).flatMap((h) => [h.phone?.replace(/\D/g, "").slice(-10), `${h.candidate_name}|${h.company_name}`.toLowerCase()].filter(Boolean)));
  const { data: companies } = await supabase.from("companies").select("id, name");
  const resolve = companyResolver((companies ?? []) as KCompany[]);

  const rows: Record<string, unknown>[] = [];
  let skipped = 0;
  for (const cells of parseTable(text)) {
    const c = cells.map((x) => x.trim());
    if (c.filter(Boolean).length < 4) continue; // "Nov", blank lines
    if (/^name$/i.test(c[0]) || /mobile|phone/i.test(c[1] ?? "")) continue; // header row
    const [candidate_name, phone, email, company_name, position, recruiter, interviewer] = c;
    if (!candidate_name || !company_name) continue;
    const pk = (phone ?? "").replace(/\D/g, "").slice(-10);
    const nk = `${candidate_name}|${company_name}`.toLowerCase();
    if ((pk && seen.has(pk)) || seen.has(nk)) {
      skipped++;
      continue;
    }
    if (pk) seen.add(pk);
    seen.add(nk);
    rows.push({
      hire_month: month,
      candidate_name: candidate_name.replace(/\s+/g, " "),
      phone: phone || null,
      email: /^\S+@\S+\.\S+$/.test(email ?? "") ? email : null,
      company_name,
      company_id: resolve(company_name)?.id ?? null,
      position: position || null,
      recruiter: personName(recruiter),
      interviewer: personName(interviewer),
      created_by: me.name,
    });
  }
  if (!rows.length) return { added: 0, skipped };
  const { error } = await supabase.from("hires").insert(rows);
  if (error) return { error: "Couldn't save the hires." };
  return { added: rows.length, skipped };
}

/** A candidate already marked Hired in a sheet (before hire dates were
 * recorded) — added to the Hires list with the date the team gives it. */
export async function addSheetHireAction(candidateId: string, hireDate: string): Promise<{ error?: string }> {
  const me = await requireMember();
  if ("error" in me) return me;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate)) return { error: "Pick the hire date." };
  const supabase = createAdminClient();
  const { data: c } = await supabase
    .from("candidates")
    .select("id, name, phone, job_role, call_done_by, tech_screening_taken_by, company_id, companies(name)")
    .eq("id", candidateId)
    .maybeSingle();
  if (!c) return { error: "Candidate not found." };
  const { data: listed } = await supabase.from("hires").select("id").eq("candidate_id", candidateId).maybeSingle();
  if (listed) return { error: "Already in the Hires list." };
  const { error } = await supabase.from("hires").insert({
    hire_month: hireDate.slice(0, 7),
    hire_date: hireDate,
    candidate_name: c.name ?? "?",
    phone: c.phone,
    company_name: (c as unknown as { companies: { name: string } | null }).companies?.name ?? "?",
    company_id: c.company_id,
    position: c.job_role,
    recruiter: personName(c.call_done_by),
    interviewer: personName(c.tech_screening_taken_by),
    created_by: me.name,
    source: "manual",
    candidate_id: c.id,
  });
  return error ? { error: error.message.includes("candidate_id") || error.message.includes("source") ? NEEDS_MIGRATION : "Couldn't save." } : {};
}

/** Sets (or clears, with an empty date) a position's closure date by hand. */
export async function setPositionClosureAction(
  jd: { company_name: string; jd_no: string | null; role: string | null; status: string | null },
  closedOn: string,
  outcome?: "fulfilled" | "closed_no_hire",
): Promise<{ error?: string }> {
  const me = await requireMember();
  if ("error" in me) return me;
  const supabase = createAdminClient();
  const key = positionKey(jd.company_name, jd.jd_no, jd.role);
  if (!closedOn) {
    const { error } = await supabase.from("position_closures").delete().eq("position_key", key);
    return error ? { error: NEEDS_MIGRATION } : {};
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(closedOn)) return { error: "Pick the closure date." };
  // Filled unless the Main tab says it closed without a hire.
  const result = outcome ?? (positionCategory(jd.status) === "closed_no_hire" ? "closed_no_hire" : "fulfilled");
  const { error } = await supabase.from("position_closures").upsert(
    { position_key: key, company_name: jd.company_name, jd_no: jd.jd_no, role: jd.role, closed_on: closedOn, outcome: result, updated_by: me.name, updated_at: new Date().toISOString() },
    { onConflict: "position_key" },
  );
  return error ? { error: NEEDS_MIGRATION } : {};
}
