import { canonicalizeName } from "@/lib/sync/nameCanon";

// Monthly KPIs for the PSM team and the overall team (2026-12-05).
//
// Where each number comes from (see the KPI page's "How these are counted"):
//   - Companies worked on in a month: any candidate sourced, called or
//     interviewed that month (sourced_date / call_date / tech_screening_date),
//     or a hire confirmed that month.
//   - PSM: a company counts for PSM when Gopichand or Hari Priya called or
//     interviewed one of its candidates that month (or is named on one of
//     its hires). Counted once even when both worked on it.
//   - Placements: the team's Hires list (confirmed hires with their month).
//     The sheets' "Hired Status" has no date and is often not updated, so it's
//     only used to check the list ("sheet not updated" remarks).
//   - Positions: the master sheet's Main-tab JDs. A JD's closure is dated by
//     its status history (recorded from the day tracking started) or by the
//     hires matched to it; a closed JD with neither is shown separately as
//     "closure date unknown" instead of being guessed into a month.
//   - Funnel: unique candidates per company process (company + mobile, or
//     name) by the date of each stage.

export const PSM_MEMBERS = ["Gopichand", "Hari Priya"];

export type KCandidate = {
  id: string;
  company_id: string;
  name: string | null;
  phone: string | null;
  sourced_date: string | null;
  call_date: string | null;
  call_done_by: string | null;
  call_status: string | null;
  tech_screening_date: string | null;
  tech_screening_taken_by: string | null;
  tech_status: string | null;
  shared_to_company: boolean | null;
  hired_status: string | null;
  hired_marked_at: string | null; // when a sheet first showed "Hired" (migration 023 trigger)
  shared_on?: string | null; // when it was shared with the company (migration 024)
  job_role: string | null;
};
export type KCompany = { id: string; name: string };
export type KJd = {
  company_name: string;
  jd_no: string | null;
  role: string | null;
  openings: number | null;
  requested_date: string | null;
  status: string | null;
};
export type KHistory = { company_name: string; jd_no: string | null; role: string | null; status: string | null; observed_at: string; first_snapshot: boolean };
/** A closure date set by hand on the KPI page — wins over everything else. */
export type KClosure = { position_key: string; closed_on: string; outcome: "fulfilled" | "closed_no_hire" };
export type KHire = {
  id: string;
  hire_month: string;
  hire_date: string | null;
  candidate_name: string;
  phone: string | null;
  email: string | null;
  company_name: string;
  company_id: string | null;
  position: string | null;
  recruiter: string | null;
  interviewer: string | null;
  remarks: string | null;
  source?: "manual" | "sheet";
  candidate_id?: string | null;
};

export type PositionCategory = "fulfilled" | "closed_no_hire" | "in_progress" | "hold" | "open";

export const POSITION_CATEGORY_LABEL: Record<PositionCategory, string> = {
  fulfilled: "Closed – filled",
  closed_no_hire: "Closed – not filled",
  in_progress: "In progress",
  hold: "On hold",
  open: "Open – awaiting profiles",
};

/** Main-tab "Current Status of the company" → category. Only a status that
 * says the requirement was filled counts as a closure; "Requirement Closed"
 * and "ID & Not Hired" end the position without a hire. */
export function positionCategory(status: string | null): PositionCategory {
  const s = (status ?? "").trim().toLowerCase();
  if (!s || /yet to share|no profiles|pending|^open$/.test(s)) return "open";
  if (/not hired/.test(s)) return "closed_no_hire";
  if (/hired|position filled|fulfilled/.test(s)) return "fulfilled";
  if (/closed|cancel|dropped/.test(s)) return "closed_no_hire";
  if (/hold|pause/.test(s)) return "hold";
  return "in_progress";
}
const isTerminal = (c: PositionCategory) => c === "fulfilled" || c === "closed_no_hire";

/** Company name → comparable key ("BillCut", "Billcut.com" → "billcut…"). */
export function normCompany(name: string): string {
  return name.toLowerCase().replace(/\b(pvt|private|ltd|limited|inc|llp|technologies|technology|solutions|software)\b/g, "").replace(/[^a-z0-9]/g, "");
}
export function positionKey(company: string, jdNo: string | null, role: string | null): string {
  return [normCompany(company), (jdNo ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""), (role ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")].join("|");
}
export function phoneKey(p: string | null | undefined): string {
  return (p ?? "").replace(/\D/g, "").slice(-10);
}
/** A person named on a hire ("No" / "NA" / "-" mean nobody). */
export function personName(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t || /^(no|na|n\/a|-|none)$/i.test(t)) return null;
  return canonicalizeName(t);
}

export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}
export function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
const inMonth = (d: string | null | undefined, month: string) => !!d && d.startsWith(month);

/** Resolves a free-typed company name to a synced company. */
export function companyResolver(companies: KCompany[]) {
  const byNorm = new Map<string, KCompany>();
  for (const c of companies) if (!byNorm.has(normCompany(c.name))) byNorm.set(normCompany(c.name), c);
  return (name: string): KCompany | null => {
    const n = normCompany(name);
    if (!n) return null;
    const exact = byNorm.get(n);
    if (exact) return exact;
    // "Billcut" ↔ "Billcut.com", "Mavenark" ↔ "MavenArk Solutions" — only when unambiguous.
    const loose = companies.filter((c) => {
      const cn = normCompany(c.name);
      return cn.length >= 4 && n.length >= 4 && (cn.startsWith(n) || n.startsWith(cn));
    });
    return loose.length === 1 ? loose[0] : null;
  };
}

const words = (s: string | null) => new Set((s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
function roleSimilarity(a: string | null, b: string | null): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size);
}


// ---------- Hire checks (the "sheet not updated" remarks) ----------

export type HireCheck = {
  hire: KHire;
  company: KCompany | null;
  candidateId: string | null;
  status: "ok" | "sheet_not_updated" | "not_in_sheet" | "company_unmatched";
  remark: string;
};

export function checkHires(hires: KHire[], candidates: KCandidate[], companies: KCompany[]): HireCheck[] {
  const resolve = companyResolver(companies);
  const byId = new Map(companies.map((c) => [c.id, c]));
  const byPhone = new Map<string, KCandidate[]>();
  for (const c of candidates) {
    const p = phoneKey(c.phone);
    if (p) byPhone.set(p, [...(byPhone.get(p) ?? []), c]);
  }
  return hires.map((h) => {
    const company = (h.company_id && byId.get(h.company_id)) || resolve(h.company_name);
    const p = phoneKey(h.phone);
    const linked = h.candidate_id ? candidates.find((c) => c.id === h.candidate_id) : undefined;
    let matches = linked ? [linked] : p ? (byPhone.get(p) ?? []) : [];
    if (!matches.length) {
      const n = h.candidate_name.trim().toLowerCase().replace(/\s+/g, " ");
      matches = candidates.filter((c) => (c.name ?? "").trim().toLowerCase().replace(/\s+/g, " ") === n && (!company || c.company_id === company.id));
    }
    const atCompany = company ? matches.filter((c) => c.company_id === company.id) : matches;
    const cand = atCompany[0] ?? null;
    if (!company)
      return { hire: h, company: null, candidateId: cand?.id ?? null, status: "company_unmatched", remark: `"${h.company_name}" isn't a synced company — check the company name` };
    if (!cand) {
      const elsewhere = matches[0] ? byId.get(matches[0].company_id)?.name : null;
      return {
        hire: h,
        company,
        candidateId: null,
        status: "not_in_sheet",
        remark: elsewhere ? `Candidate is in ${elsewhere}'s sheet, not ${company.name}'s` : `Not in ${company.name}'s sheet — data not updated`,
      };
    }
    if (/^hired$/i.test((cand.hired_status ?? "").trim()))
      return {
        hire: h,
        company,
        candidateId: cand.id,
        status: "ok",
        remark:
          h.source === "sheet" && cand.hired_marked_at
            ? `Added automatically — sheet marked Hired on ${new Date(cand.hired_marked_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
            : "Sheet shows Hired",
      };
    return {
      hire: h,
      company,
      candidateId: cand.id,
      status: "sheet_not_updated",
      remark: `Sheet not updated — Hired Status is ${cand.hired_status ? `"${cand.hired_status}"` : "blank"}`,
    };
  });
}

// ---------- Monthly KPIs ----------

export type Filters = { company?: string; member?: string; position?: string; status?: PositionCategory | "" };

export type PositionRow = {
  key: string;
  company: string;
  jdCompany: string; // as written in the Main tab (what closures are keyed by)
  companyId: string | null;
  jdNo: string | null;
  role: string | null;
  openings: number;
  requestedDate: string | null;
  currentStatus: string | null;
  category: PositionCategory; // as of the selected month
  hires: { name: string; month: string }[];
  closureMonth: string | null;
  closedOn: string | null; // exact date, when set by hand
  closureSource: "manual" | "history" | "hires" | null;
  note: string | null;
};

export type ScopeResult = {
  fill: { filled: number; openings: number; positions: { company: string; jdNo: string | null; role: string | null; openings: number; hires: number }[]; unmatchedHires: number };
  companies: { id: string; name: string; contributors: string[]; hires: number }[];
  placements: (HireCheck & { jdKey: string | null })[];
  positions: {
    rows: PositionRow[]; // counted positions for the month
    unknownClosure: PositionRow[]; // closed, but when isn't known — not in the rate
    closedInMonth: number;
    total: number;
    byCategory: Record<PositionCategory, number>;
  };
  funnel: { considered: number; hired: number };
};

export type KpiResult = {
  month: string;
  overall: ScopeResult;
  psm: ScopeResult;
  psmBreakdown: { member: string; companies: number }[];
  options: { companies: { id: string; name: string }[]; members: string[]; positions: { key: string; label: string }[] };
  // Profiles shared with companies this month, batch by batch (company + share date).
  shareBatches: { company: string; date: string; total: number; psm: number; people: string[] }[];
  quality: {
    hireChecks: HireCheck[]; // every hire in the month, with its sheet check
    // "Hired" in a sheet but missing from the Hires list (any month) — no date to count them by.
    sheetHiredNotListed: { id: string; name: string; company: string; companyId: string; phone: string | null; role: string | null; recruiter: string | null; interviewer: string | null }[];
    unmatchedJdCompanies: string[];
    historyFrom: string | null; // when position tracking began
  };
};

/** Test/demo companies, never counted (confirmed with the user 2026-12-05). */
export function isTestCompany(name: string): boolean {
  return /^(xyz|zz(\s.*)?|.*\btest co)$/i.test(name.trim());
}

export function computeKpis(input: {
  month: string;
  candidates: KCandidate[];
  companies: KCompany[];
  jds: KJd[];
  history: KHistory[];
  hires: KHire[];
  closures?: KClosure[];
  filters?: Filters;
}): KpiResult {
  const { month, jds, hires } = input;
  // Test companies (Xyz, ZZ …, Stage Test Co) aren't real work — left out everywhere.
  const companies = input.companies.filter((c) => !isTestCompany(c.name));
  const realIds = new Set(companies.map((c) => c.id));
  const candidates = input.candidates.filter((c) => realIds.has(c.company_id));
  const history = input.history.map((h) => ({ ...h, position_key: positionKey(h.company_name, h.jd_no, h.role) }));
  const manualClosure = new Map((input.closures ?? []).map((c) => [c.position_key, c]));
  const filters = input.filters ?? {};
  const { end } = monthBounds(month);
  const prev = prevMonth(month);
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const resolve = companyResolver(companies);
  const allChecks = checkHires(hires, candidates, companies);

  // Companies worked on in a month = companies where interviews were taken
  // that month (confirmed with the user 2026-12-05), plus the companies of the
  // month's hires — with who took the interviews (or is on a hire).
  const contributorsFor = (m: string) => {
    const active = new Map<string, Set<string>>();
    const touch = (companyId: string, person: string | null) => {
      if (!active.has(companyId)) active.set(companyId, new Set());
      if (person) active.get(companyId)!.add(person);
    };
    for (const c of candidates)
      if (inMonth(c.tech_screening_date, m) && personName(c.tech_screening_taken_by)) touch(c.company_id, personName(c.tech_screening_taken_by));
    for (const hc of allChecks)
      if (hc.hire.hire_month === m && hc.company) {
        touch(hc.company.id, personName(hc.hire.recruiter));
        touch(hc.company.id, personName(hc.hire.interviewer));
      }
    return active;
  };
  const active = contributorsFor(month);
  const activePrev = contributorsFor(prev);

  // JDs, resolved to companies, with hires matched to them.
  const historyByKey = new Map<string, KHistory[]>();
  for (const h of history) historyByKey.set(h.position_key, [...(historyByKey.get(h.position_key) ?? []), h]);
  for (const list of historyByKey.values()) list.sort((a, b) => a.observed_at.localeCompare(b.observed_at));
  const historyFrom = history.length ? history.reduce((min, h) => (h.observed_at < min ? h.observed_at : min), history[0].observed_at) : null;

  const unmatchedJdCompanies = new Set<string>();
  const jdRows = jds
    .filter((j) => j.company_name && !/^https?:/i.test(j.company_name))
    .map((j) => {
      const company = resolve(j.company_name);
      if (!company) unmatchedJdCompanies.add(j.company_name);
      return { jd: j, company, key: positionKey(j.company_name, j.jd_no, j.role) };
    });
  const jdsByCompany = new Map<string, typeof jdRows>();
  for (const r of jdRows) if (r.company) jdsByCompany.set(r.company.id, [...(jdsByCompany.get(r.company.id) ?? []), r]);

  // Each hire → the company's JD whose role fits best (the only JD, if just one).
  const hireJd = new Map<string, string | null>();
  const hiresByJd = new Map<string, HireCheck[]>();
  for (const hc of allChecks) {
    // Only JDs already requested by the end of the hire's month.
    const hireEnd = monthBounds(hc.hire.hire_month).end;
    const list = (hc.company ? (jdsByCompany.get(hc.company.id) ?? []) : []).filter((r) => !r.jd.requested_date || r.jd.requested_date <= hireEnd);
    let best: (typeof list)[number] | null = list.length === 1 ? list[0] : null;
    if (!best && list.length > 1) {
      const scored = list.map((r) => ({ r, s: roleSimilarity(hc.hire.position, r.jd.role) })).sort((a, b) => b.s - a.s);
      if (scored[0].s > 0 && (scored.length === 1 || scored[0].s > scored[1].s)) best = scored[0].r;
    }
    hireJd.set(hc.hire.id, best?.key ?? null);
    if (best) hiresByJd.set(best.key, [...(hiresByJd.get(best.key) ?? []), hc]);
  }

  // A JD's closure month: a dated status change to closed, else its hires (once they fill every opening).
  const closureOf = (
    key: string,
    jd: KJd,
  ): { month: string | null; closedOn?: string; source: "manual" | "history" | "hires" | null; category: PositionCategory; note: string | null } => {
    const manual = manualClosure.get(key);
    if (manual) return { month: manual.closed_on.slice(0, 7), closedOn: manual.closed_on, source: "manual", category: manual.outcome, note: "Closure date set by hand" };
    const current = positionCategory(jd.status);
    const hist = (historyByKey.get(key) ?? []).filter((h) => !h.first_snapshot);
    const closing = hist.find((h) => isTerminal(positionCategory(h.status)));
    const jdHires = (hiresByJd.get(key) ?? []).map((h) => h.hire.hire_month).sort();
    const openings = Math.max(1, jd.openings ?? 1);
    if (closing && isTerminal(current)) return { month: closing.observed_at.slice(0, 7), source: "history", category: current, note: null };
    // Main tab says filled and hires are recorded: it closed with its last hire.
    if (current === "fulfilled" && jdHires.length)
      return {
        month: jdHires[jdHires.length - 1],
        source: "hires",
        category: "fulfilled",
        note: jdHires.length < openings ? `${jdHires.length} of ${openings} openings are in the Hires list` : null,
      };
    if (jdHires.length >= openings)
      return {
        month: jdHires[jdHires.length - 1],
        source: "hires",
        category: "fulfilled",
        note: current === "fulfilled" ? null : `Main tab not updated — status is "${jd.status ?? "blank"}" though ${jdHires.length} hire${jdHires.length > 1 ? "s" : ""} recorded`,
      };
    return { month: null, source: null, category: current, note: null };
  };

  // Status of a JD at the end of the month: history if we have it, else today's.
  const statusAt = (key: string, jd: KJd): string | null => {
    const hist = historyByKey.get(key) ?? [];
    const before = hist.filter((h) => h.observed_at.slice(0, 10) <= end);
    return before.length ? before[before.length - 1].status : jd.status;
  };

  const scope = (
    pick: (companyId: string, contributors: Set<string>) => boolean,
    prevPick: (companyId: string, contributors: Set<string>) => boolean,
    countShare: (involved: string[]) => boolean,
  ): ScopeResult => {
    const inScope = new Set<string>();
    for (const [id, who] of active) if (pick(id, who)) inScope.add(id);
    const prevScope = new Set<string>();
    for (const [id, who] of activePrev) if (prevPick(id, who)) prevScope.add(id);

    // KPI 1 + 3: hires of the month in scope companies.
    const placements = allChecks
      .filter((hc) => hc.hire.hire_month === month && hc.company && inScope.has(hc.company.id))
      .map((hc) => ({ ...hc, jdKey: hireJd.get(hc.hire.id) ?? null }))
      .filter((p) => !filters.position || p.jdKey === filters.position);
    const hiresByCompany = new Map<string, number>();
    for (const p of placements) hiresByCompany.set(p.company!.id, (hiresByCompany.get(p.company!.id) ?? 0) + 1);

    // KPI 2: positions.
    const rows: PositionRow[] = [];
    const unknownClosure: PositionRow[] = [];
    for (const r of jdRows) {
      if (!r.company) continue;
      const cid = r.company.id;
      const { jd, key } = r;
      if (jd.requested_date && jd.requested_date > end) continue; // not requested yet
      const closure = closureOf(key, jd);
      const closedThisMonth = closure.month === month;
      // Worked on this month: its company was active this month, or it closed
      // this month after being worked on last month (closures land in the month they happen).
      const worked = inScope.has(cid) || (closedThisMonth && (prevScope.has(cid) || inScope.has(cid)));
      if (!worked) continue;
      if (closure.month && closure.month < month) continue; // closed in an earlier month
      const row: PositionRow = {
        key,
        company: r.company.name,
        jdCompany: jd.company_name,
        companyId: cid,
        jdNo: jd.jd_no,
        role: jd.role,
        openings: Math.max(1, jd.openings ?? 1),
        requestedDate: jd.requested_date,
        currentStatus: jd.status,
        category: "in_progress",
        hires: (hiresByJd.get(key) ?? []).map((h) => ({ name: h.hire.candidate_name, month: h.hire.hire_month })),
        closureMonth: closure.month,
        closedOn: closure.closedOn ?? null,
        closureSource: closure.source,
        note: closure.note,
      };
      if (closedThisMonth) row.category = closure.category;
      else if (closure.month && closure.month > month) {
        row.category = "in_progress";
        row.note = `Closed later, in ${closure.month}`;
      } else {
        const cat = positionCategory(statusAt(key, jd));
        if (isTerminal(cat)) {
          // Closed, but no dated change or hire places the closure in a month.
          row.category = cat;
          row.note = "Closure date unknown — add its hire to the Hires list (or it closed before tracking began)";
          if (!filters.position || filters.position === key) unknownClosure.push(row);
          continue;
        }
        row.category = cat;
        if (row.hires.length) row.note = `${row.hires.length} of ${row.openings} openings filled`;
        else if (!historyFrom || historyFrom.slice(0, 10) > end) row.note = row.note ?? "Status as of today (no history for this month)";
      }
      if (filters.position && filters.position !== key) continue;
      if (filters.status && filters.status !== row.category) continue;
      rows.push(row);
    }
    const byCategory = { fulfilled: 0, closed_no_hire: 0, in_progress: 0, hold: 0, open: 0 } as Record<PositionCategory, number>;
    for (const r of rows) byCategory[r.category]++;

    // KPI 4 (confirmed with the user 2026-12-05): profiles considered = only
    // the profiles shared with the company that month (sent in a Company
    // Sheet batch, by its share date). PSM = those Gopichand or Hari Priya
    // were involved in (did the call or the interview).
    const considered = new Set<string>();
    for (const c of sharedThisMonth) {
      const who = involved(c);
      if (!countShare(who)) continue;
      if (filters.company && c.company_id !== filters.company) continue;
      if (filters.member && !who.includes(filters.member)) continue;
      considered.add(ident(c));
    }

    // KPI 2 (the team's method, confirmed 2026-12-05): openings filled = the
    // month's hires ÷ the openings of the positions they filled (each position
    // once; a hire not matched to a Main-tab JD counts as 1 opening).
    const fillJds = new Map<string, { company: string; jdNo: string | null; role: string | null; openings: number; hires: number }>();
    let unmatchedHires = 0;
    for (const p of placements) {
      const row = p.jdKey ? jdRows.find((r) => r.key === p.jdKey) : null;
      if (!row) {
        unmatchedHires++;
        continue;
      }
      const e = fillJds.get(row.key) ?? { company: row.company?.name ?? row.jd.company_name, jdNo: row.jd.jd_no, role: row.jd.role, openings: Math.max(1, row.jd.openings ?? 1), hires: 0 };
      e.hires++;
      fillJds.set(row.key, e);
    }
    const fill = {
      filled: placements.length,
      openings: [...fillJds.values()].reduce((n, e) => n + e.openings, 0) + unmatchedHires,
      positions: [...fillJds.values()],
      unmatchedHires,
    };

    return {
      fill,
      companies: [...inScope]
        .map((id) => ({
          id,
          name: companyById.get(id)?.name ?? "?",
          contributors: [...(active.get(id) ?? [])].sort(),
          hires: hiresByCompany.get(id) ?? 0,
        }))
        .sort((a, b) => b.hires - a.hires || a.name.localeCompare(b.name)),
      placements,
      positions: { rows, unknownClosure, closedInMonth: byCategory.fulfilled, total: rows.length, byCategory },
      funnel: { considered: considered.size, hired: placements.length },
    };
  };

  // Profiles shared with the company this month — one per candidate per company.
  const ident = (c: KCandidate) => `${c.company_id}|${phoneKey(c.phone) || (c.name ?? "").trim().toLowerCase()}`;
  const involved = (c: KCandidate) =>
    [personName(c.call_done_by), personName(c.tech_screening_taken_by)].filter((p): p is string => !!p);
  const seenShare = new Set<string>();
  const sharedThisMonth = candidates.filter((c) => {
    if (!inMonth(c.shared_on ?? null, month)) return false;
    const k = ident(c);
    if (seenShare.has(k)) return false;
    seenShare.add(k);
    return true;
  });
  // Batches: a company's profiles shared on the same day.
  const batchMap = new Map<string, { company: string; date: string; total: number; psm: number; people: Set<string> }>();
  for (const c of sharedThisMonth) {
    if (filters.company && c.company_id !== filters.company) continue;
    const name = companyById.get(c.company_id)?.name ?? "?";
    const key = `${name}|${c.shared_on}`;
    const b = batchMap.get(key) ?? { company: name, date: c.shared_on!, total: 0, psm: 0, people: new Set<string>() };
    const who = involved(c);
    b.total++;
    if (who.some((p) => PSM_MEMBERS.includes(p))) b.psm++;
    for (const p of who) b.people.add(p);
    batchMap.set(key, b);
  }
  const shareBatches = [...batchMap.values()]
    .map((b) => ({ company: b.company, date: b.date, total: b.total, psm: b.psm, people: [...b.people].sort() }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.company.localeCompare(b.company));

  const filterPick = (id: string, who: Set<string>) =>
    (!filters.company || filters.company === id) && (!filters.member || who.has(filters.member));
  const isPsm = (who: Set<string>) => PSM_MEMBERS.some((m) => who.has(m));
  const overall = scope(filterPick, (id, who) => filterPick(id, who), () => true);
  const psm = scope(
    (id, who) => isPsm(who) && filterPick(id, who),
    (id, who) => isPsm(who) && filterPick(id, who),
    (who) => who.some((p) => PSM_MEMBERS.includes(p)),
  );

  const members = new Set<string>();
  for (const who of active.values()) for (const p of who) members.add(p);
  const listedPhones = new Set(hires.map((h) => phoneKey(h.phone)).filter(Boolean));
  const sheetHiredNotListed = candidates
    .filter(
      (c) =>
        /^hired$/i.test((c.hired_status ?? "").trim()) &&
        !allChecks.some((hc) => hc.candidateId === c.id) &&
        !(phoneKey(c.phone) && listedPhones.has(phoneKey(c.phone))),
    )
    .map((c) => ({
      id: c.id,
      name: c.name ?? "",
      company: companyById.get(c.company_id)?.name ?? "?",
      companyId: c.company_id,
      phone: c.phone,
      role: c.job_role,
      recruiter: canonicalizeName(c.call_done_by),
      interviewer: canonicalizeName(c.tech_screening_taken_by),
    }))
    .sort((a, b) => a.company.localeCompare(b.company));

  return {
    month,
    overall,
    psm,
    psmBreakdown: PSM_MEMBERS.map((m) => ({ member: m, companies: [...active].filter(([, who]) => who.has(m)).length })),
    options: {
      companies: [...active.keys()].map((id) => ({ id, name: companyById.get(id)?.name ?? "?" })).sort((a, b) => a.name.localeCompare(b.name)),
      members: [...members].sort(),
      positions: jdRows
        .filter((r) => r.company && active.has(r.company.id))
        .map((r) => ({ key: r.key, label: `${r.company!.name} — ${r.jd.jd_no ?? ""} ${r.jd.role ?? ""}`.trim() }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    },
    shareBatches,
    quality: {
      hireChecks: allChecks.filter((hc) => hc.hire.hire_month === month),
      sheetHiredNotListed,
      unmatchedJdCompanies: [...unmatchedJdCompanies].sort(),
      historyFrom,
    },
  };
}
