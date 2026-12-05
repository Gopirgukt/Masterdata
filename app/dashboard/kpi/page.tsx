"use client";

import { Skeleton, SkeletonRows } from "@/components/Skeleton";
import {
  Fragment,
  useCallback,
  useEffect,
  useState,
  useTransition,
} from "react";
import {
  addHireAction,
  addSheetHireAction,
  deleteHireAction,
  setPositionClosureAction,
  getKpiAction,
  importHiresAction,
  updateHireCellAction,
  type HireField,
} from "@/app/dashboard/kpi-actions";
import {
  POSITION_CATEGORY_LABEL,
  type Filters,
  type HireCheck,
  type KpiResult,
  type PositionCategory,
  type PositionRow,
  type ScopeResult,
} from "@/lib/kpi/compute";
import { GridCell } from "@/components/workspace/GridCell";

// Monthly KPIs (2026-12-05): PSM team vs overall team — placements, position
// closure rate, company hiring conversion and the profile → hire funnel —
// plus the Hires list they're counted from (entered by the team, checked
// against the synced sheets).

type Tab = "psm" | "overall" | "hires";

const pct = (n: number, d: number) =>
  d ? `${((n / d) * 100).toFixed(1)}%` : "–";
const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
function thisMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const CATEGORY_TONE: Record<PositionCategory, string> = {
  fulfilled: "bg-success/10 text-success",
  closed_no_hire: "bg-surface-hover text-ink-secondary",
  in_progress: "bg-accent-soft text-accent",
  hold: "bg-warning-soft text-warning",
  open: "bg-surface-hover text-ink-secondary",
};
const CHECK_TONE: Record<HireCheck["status"], string> = {
  ok: "text-success",
  sheet_not_updated: "text-warning",
  not_in_sheet: "text-danger",
  company_unmatched: "text-danger",
};

const selectClass =
  "rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent";
const th =
  "whitespace-nowrap px-3 py-2 text-left text-xs font-medium text-ink-secondary";
const td = "px-3 py-2 align-top text-sm";

function Card({
  kpi,
  title,
  value,
  sub,
  detail,
}: {
  kpi: string;
  title: string;
  value: string;
  sub: string;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">
        {kpi}
      </div>
      <div className="mt-0.5 text-sm font-medium text-ink">{title}</div>
      <div className="mt-2 text-3xl font-semibold text-ink">{value}</div>
      <div className="mt-1 text-xs text-ink-secondary">{sub}</div>
      {detail && <div className="mt-1 text-xs text-warning">{detail}</div>}
    </div>
  );
}

function Section({
  title,
  children,
  hint,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {hint && <p className="text-xs text-ink-secondary">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** A position's closure date — set or corrected by hand (it then wins over
 * the Main tab and the hires). Read-only for viewers who aren't signed in. */
function ClosureDate({
  p,
  canEdit,
  onChange,
}: {
  p: PositionRow;
  canEdit: boolean;
  onChange: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const label = p.closedOn
    ? new Date(`${p.closedOn}T00:00`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : p.closureMonth
      ? monthLabel(p.closureMonth)
      : "-";
  const save = (date: string) =>
    start(async () => {
      const r = await setPositionClosureAction(
        {
          company_name: p.jdCompany,
          jd_no: p.jdNo,
          role: p.role,
          status: p.currentStatus,
        },
        date,
      );
      if (r.error) return setError(r.error);
      setError(null);
      onChange();
    });
  if (!canEdit) return <span>{label}</span>;
  return (
    <div className={`flex flex-col gap-0.5 ${pending ? "opacity-50" : ""}`}>
      <span className="flex items-center gap-1">
        <input
          type="date"
          defaultValue={p.closedOn ?? ""}
          key={p.closedOn ?? "none"}
          disabled={pending}
          aria-label={`Closure date for ${p.company} ${p.jdNo ?? ""}`}
          onChange={(e) => e.target.value && save(e.target.value)}
          className="w-[8.5rem] rounded border border-line-strong bg-surface px-1.5 py-0.5 text-xs text-ink outline-none focus:border-accent"
        />
        {p.closedOn && (
          <button
            onClick={() => save("")}
            title="Clear the date set by hand"
            className="text-xs text-ink-muted hover:text-danger"
          >
            ✕
          </button>
        )}
      </span>
      {!p.closedOn && p.closureMonth && (
        <span className="text-[11px] text-ink-secondary">
          {monthLabel(p.closureMonth)}{" "}
          {p.closureSource === "hires"
            ? "(from hires)"
            : p.closureSource === "history"
              ? "(status change)"
              : ""}
        </span>
      )}
      {error && <span className="text-[11px] text-danger">{error}</span>}
    </div>
  );
}

function ScopeView({
  s,
  label,
  result,
  canEdit,
  onChange,
}: {
  s: ScopeResult;
  label: string;
  result: KpiResult;
  canEdit: boolean;
  onChange: () => void;
}) {
  const [showUnknown, setShowUnknown] = useState(false);
  const companiesWithHire = s.companies.filter((c) => c.hires > 0).length;
  const f = s.funnel;
  const stages = [
    {
      label: "Profiles considered",
      n: f.considered,
      hint: "sent to the company this month (Company Sheet batches)",
    },
    { label: "Hired", n: f.hired, hint: "from the Hires list" },
  ];
  const max = Math.max(1, f.considered);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card
          kpi="KPI 1"
          title="Total placements"
          value={String(s.placements.length)}
          sub={`${companiesWithHire} compan${companiesWithHire === 1 ? "y" : "ies"} · confirmed hires in ${monthLabel(result.month)}`}
        />
        <Card
          kpi="KPI 2"
          title="Openings filled"
          value={pct(s.fill.filled, s.fill.openings)}
          sub={`${s.fill.filled} hired of ${s.fill.openings} openings at the positions they filled`}
          detail={`Positions fully closed: ${s.positions.closedInMonth} of ${s.positions.total}`}
        />
        <Card
          kpi="KPI 3"
          title="Company hiring conversion"
          value={pct(companiesWithHire, s.companies.length)}
          sub={`${companiesWithHire} of ${s.companies.length} companies hired at least one`}
        />
        <Card
          kpi="KPI 4"
          title="Profiles considered → hired"
          value={pct(f.hired, f.considered)}
          sub={`${f.hired} hired of ${f.considered} unique profiles considered`}
        />
      </div>

      <Section
        title="KPI 1 · Placements"
        hint={`Confirmed hires in ${monthLabel(result.month)} at ${label} companies.`}
      >
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead className="bg-surface-hover">
              <tr>
                {[
                  "Candidate",
                  "Company",
                  "Position",
                  "Recruiter",
                  "Interviewer",
                  "Sheet check",
                ].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.placements.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-6 text-center text-sm text-ink-muted"
                  >
                    No hires recorded for this month — add them in the Hires
                    list.
                  </td>
                </tr>
              )}
              {s.placements.map((p) => (
                <tr key={p.hire.id} className="border-t border-line">
                  <td className={`${td} font-medium text-ink`}>
                    {p.hire.candidate_name}
                  </td>
                  <td className={td}>
                    {p.company?.name ?? p.hire.company_name}
                  </td>
                  <td className={td}>{p.hire.position ?? "-"}</td>
                  <td className={td}>{p.hire.recruiter ?? "-"}</td>
                  <td className={td}>{p.hire.interviewer ?? "-"}</td>
                  <td className={`${td} ${CHECK_TONE[p.status]}`}>
                    {p.remark}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="KPI 2 · Openings filled"
        hint="The month's hires ÷ the openings (Main tab) of the positions they were hired into. A hire not matched to a JD counts as 1 opening."
      >
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead className="bg-surface-hover">
              <tr>
                {["Company", "JD", "Role", "Hired", "Openings"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.fill.positions.map((p) => (
                <tr key={`${p.company}|${p.jdNo}|${p.role}`} className="border-t border-line">
                  <td className={`${td} font-medium text-ink`}>{p.company}</td>
                  <td className={td}>{p.jdNo ?? "-"}</td>
                  <td className={td}>{p.role ?? "-"}</td>
                  <td className={td}>{p.hires}</td>
                  <td className={td}>{p.openings}</td>
                </tr>
              ))}
              {s.fill.unmatchedHires > 0 && (
                <tr className="border-t border-line">
                  <td className={`${td} text-ink-secondary`} colSpan={3}>
                    Hires not matched to a JD (check the Position in the Hires list)
                  </td>
                  <td className={td}>{s.fill.unmatchedHires}</td>
                  <td className={td}>{s.fill.unmatchedHires}</td>
                </tr>
              )}
              {s.fill.filled === 0 && (
                <tr>
                  <td className={`${td} text-ink-muted`} colSpan={5}>
                    No hires this month.
                  </td>
                </tr>
              )}
              {s.fill.filled > 0 && (
                <tr className="border-t-2 border-line-strong font-medium text-ink">
                  <td className={td} colSpan={3}>
                    Total
                  </td>
                  <td className={td}>{s.fill.filled}</td>
                  <td className={td}>{s.fill.openings}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Positions worked on"
        hint="Main-tab JDs of the companies worked on this month, plus JDs that closed this month after being worked on last month. Only filled positions count as closed."
      >
        <div className="flex flex-wrap gap-2">
          {(Object.keys(POSITION_CATEGORY_LABEL) as PositionCategory[]).map(
            (c) => (
              <span
                key={c}
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${CATEGORY_TONE[c]}`}
              >
                {POSITION_CATEGORY_LABEL[c]}: {s.positions.byCategory[c]}
              </span>
            ),
          )}
          <span className="rounded-full bg-surface-hover px-2.5 py-1 text-xs text-ink-secondary">
            Total: {s.positions.total}
          </span>
        </div>
        <div className="max-h-[28rem] overflow-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface-hover">
              <tr>
                {[
                  "Company",
                  "JD",
                  "Role",
                  "Openings",
                  "Status this month",
                  "Closed in",
                  "Hires",
                  "Main-tab status today",
                  "Note",
                ].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.positions.rows.map((p) => (
                <tr key={p.key} className="border-t border-line">
                  <td className={`${td} font-medium text-ink`}>{p.company}</td>
                  <td className={`${td} whitespace-nowrap`}>{p.jdNo ?? "-"}</td>
                  <td className={td}>{p.role ?? "-"}</td>
                  <td className={td}>{p.openings}</td>
                  <td className={td}>
                    <span
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${CATEGORY_TONE[p.category]}`}
                    >
                      {POSITION_CATEGORY_LABEL[p.category]}
                    </span>
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    <ClosureDate p={p} canEdit={canEdit} onChange={onChange} />
                  </td>
                  <td className={td}>
                    {p.hires.map((h) => h.name).join(", ") || "-"}
                  </td>
                  <td className={`${td} text-ink-secondary`}>
                    {p.currentStatus ?? "-"}
                  </td>
                  <td className={`${td} text-xs text-ink-secondary`}>
                    {p.note ?? ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {s.positions.unknownClosure.length > 0 && (
          <div className="rounded-lg border border-warning/40 bg-warning-soft/40 p-3 text-sm">
            <button
              onClick={() => setShowUnknown((v) => !v)}
              className="font-medium text-ink"
            >
              {showUnknown ? "▾" : "▸"} {s.positions.unknownClosure.length}{" "}
              closed positions with no closure date (not in the rate)
            </button>
            <p className="text-xs text-ink-secondary">
              The Main tab shows them closed, but nothing says when. Set the
              closure date here (or add the hire to the Hires list) and it
              counts in that month.
            </p>
            {showUnknown && (
              <ul className="mt-2 flex flex-col gap-1.5 text-xs text-ink-secondary">
                {s.positions.unknownClosure.map((p) => (
                  <li key={p.key} className="flex flex-wrap items-center gap-2">
                    <ClosureDate p={p} canEdit={canEdit} onChange={onChange} />
                    <span>
                      <b className="text-ink">{p.company}</b> — {p.jdNo}{" "}
                      {p.role} ({p.currentStatus})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Section>

      <Section
        title="KPI 3 · Companies"
        hint="Each company once, however many hires. Selected-but-not-hired doesn't count."
      >
        <div className="max-h-[24rem] overflow-auto rounded-lg border border-line bg-surface">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface-hover">
              <tr>
                {["Company", "Worked on by", "Hires", "Status"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.companies.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <td className={`${td} font-medium text-ink`}>{c.name}</td>
                  <td className={`${td} text-ink-secondary`}>
                    {c.contributors.join(", ") || "—"}
                  </td>
                  <td className={td}>{c.hires}</td>
                  <td className={td}>
                    {c.hires ? (
                      <span className="text-success">Hired</span>
                    ) : (
                      <span className="text-ink-muted">No confirmed hire</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="KPI 4 · Profile funnel"
        hint="Only profiles sent to the company this month, in Company Sheet batches. PSM: the ones Gopichand or Hari Priya called or interviewed."
      >
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4">
          {stages.map((st, i) => (
            <div
              key={st.label}
              className="grid grid-cols-[11rem_1fr_7rem] items-center gap-3 text-sm max-sm:grid-cols-[8rem_1fr_5rem]"
            >
              <div>
                <div className="font-medium text-ink">{st.label}</div>
                <div className="text-[11px] text-ink-muted">{st.hint}</div>
              </div>
              <div className="h-5 overflow-hidden rounded bg-surface-hover">
                <div
                  className="h-full rounded bg-accent"
                  style={{
                    width: `${Math.max(st.n ? 1 : 0, (st.n / max) * 100)}%`,
                  }}
                />
              </div>
              <div className="text-right">
                <span className="font-semibold text-ink">{st.n}</span>
                <span className="ml-1 text-xs text-ink-secondary">
                  {i === 0 ? "" : pct(st.n, f.considered)}
                </span>
              </div>
            </div>
          ))}
          <p className="mt-1 text-xs text-ink-secondary">
            Hired as a percentage of the profiles considered.
          </p>
        </div>
        <ShareBatches batches={result.shareBatches} month={result.month} />
      </Section>
    </div>
  );
}

/** The month's shares, batch by batch: total sent, with and without PSM. */
function ShareBatches({
  batches,
  month,
}: {
  batches: KpiResult["shareBatches"];
  month: string;
}) {
  const [open, setOpen] = useState(false);
  const total = batches.reduce((n, b) => n + b.total, 0);
  const psm = batches.reduce((n, b) => n + b.psm, 0);
  return (
    <div className="rounded-lg border border-line bg-surface text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3">
        <span>
          <b className="text-ink">{total}</b>{" "}
          <span className="text-ink-secondary">
            profiles shared in {monthLabel(month)} ({batches.length} batches)
          </span>
        </span>
        <span>
          <b className="text-ink">{psm}</b>{" "}
          <span className="text-ink-secondary">with PSM involved</span>
        </span>
        <span>
          <b className="text-ink">{total - psm}</b>{" "}
          <span className="text-ink-secondary">without PSM</span>
        </span>
        {batches.length > 0 && (
          <button
            onClick={() => setOpen((v) => !v)}
            className="ml-auto text-xs font-medium text-accent hover:underline"
          >
            {open ? "Hide batches" : "Show batches"}
          </button>
        )}
      </div>
      {open && (
        <div className="max-h-[24rem] overflow-auto border-t border-line">
          <table className="w-full">
            <thead className="sticky top-0 bg-surface-hover">
              <tr>
                {["Shared on", "Company", "Profiles", "PSM involved", "Without PSM", "Called / interviewed by"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <tr key={`${b.company}|${b.date}`} className="border-t border-line">
                  <td className={td}>
                    {new Date(`${b.date}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </td>
                  <td className={`${td} font-medium text-ink`}>{b.company}</td>
                  <td className={td}>{b.total}</td>
                  <td className={td}>{b.psm}</td>
                  <td className={td}>{b.total - b.psm}</td>
                  <td className={`${td} text-ink-secondary`}>{b.people.join(", ") || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** First load: the page's shape (filters, four KPI cards, a table) shimmering. */
function KpiSkeleton() {
  return (
    <div role="status" aria-label="Loading the KPIs" className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        {["w-36", "w-40", "w-44", "w-40"].map((w, i) => (
          <Skeleton key={i} className={`h-8 ${w}`} />
        ))}
      </div>
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-lg border border-line bg-surface p-4">
            <Skeleton className="h-3 w-12" />
            <Skeleton className="mt-2 h-4 w-36" />
            <Skeleton className="mt-3 h-8 w-20" />
            <Skeleton className="mt-2 h-3 w-[85%]" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full">
          <tbody>
            <SkeletonRows colSpan={5} rows={5} />
          </tbody>
        </table>
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}

// ---- Hires list ----

const HIRE_COLUMNS: { field: HireField; label: string; width: string }[] = [
  { field: "candidate_name", label: "Candidate", width: "min-w-[11rem]" },
  { field: "phone", label: "Mobile", width: "min-w-[8rem]" },
  { field: "email", label: "Mail ID", width: "min-w-[12rem]" },
  { field: "company_name", label: "Company", width: "min-w-[9rem]" },
  { field: "position", label: "Position", width: "min-w-[12rem]" },
  { field: "recruiter", label: "Recruiter", width: "min-w-[7rem]" },
  { field: "interviewer", label: "Interviewer", width: "min-w-[7rem]" },
  { field: "hire_month", label: "Hire month", width: "min-w-[6rem]" },
  { field: "hire_date", label: "Hire date", width: "min-w-[7.5rem]" },
  { field: "remarks", label: "Remarks", width: "min-w-[12rem]" },
];

/** Marked Hired in a sheet before hire dates were recorded: give it a date and it's added to the Hires list (and counted in that month). */
function SheetHiredRow({
  c,
  onChange,
}: {
  c: KpiResult["quality"]["sheetHiredNotListed"][number];
  onChange: () => void;
}) {
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <tr className="border-t border-line">
      <td className={`${td} font-medium text-ink`}>{c.name}</td>
      <td className={td}>{c.company}</td>
      <td className={td}>{c.role ?? "-"}</td>
      <td className={td}>{c.recruiter ?? "-"}</td>
      <td className={td}>{c.interviewer ?? "-"}</td>
      <td className={td}>
        <span className="flex items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label={`Hire date for ${c.name}`}
            className="rounded border border-line-strong bg-surface px-1.5 py-0.5 text-xs text-ink outline-none focus:border-accent"
          />
          <button
            disabled={pending || !date}
            onClick={() =>
              start(async () => {
                const r = await addSheetHireAction(c.id, date);
                if (r.error) return setError(r.error);
                onChange();
              })
            }
            className="rounded bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
          >
            {pending ? "Adding…" : "Add"}
          </button>
        </span>
        {error && <span className="text-[11px] text-danger">{error}</span>}
      </td>
    </tr>
  );
}

function HiresView({
  month,
  checks,
  sheetHired,
  canEdit,
  onChange,
}: {
  month: string;
  checks: HireCheck[];
  sheetHired: KpiResult["quality"]["sheetHiredNotListed"];
  canEdit: boolean;
  onChange: () => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const notUpdated = checks.filter((c) => c.status !== "ok").length;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-secondary">
        Confirmed hires for <b className="text-ink">{monthLabel(month)}</b> —
        what placements, company conversion and position closures are counted
        from. Each one is checked against the synced sheets;{" "}
        <span className="text-warning">amber</span> /{" "}
        <span className="text-danger">red</span> remarks mean the sheet still
        needs updating. When a sheet&apos;s Hired Status changes to Hired, the
        hire is added here automatically in that month. Click a Hire date to
        correct it — the hire moves to that date&apos;s month.
      </p>
      {checks.length > 0 && (
        <p
          className={`text-sm ${notUpdated ? "text-warning" : "text-success"}`}
        >
          {notUpdated
            ? `${notUpdated} of ${checks.length} hires not updated in the sheets.`
            : `All ${checks.length} hires match the sheets.`}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="text-sm">
          <thead className="bg-surface-hover">
            <tr>
              {HIRE_COLUMNS.map((c) => (
                <Fragment key={c.field}>
                  <th className={`${th} ${c.width} border-r border-line`}>
                    {c.label}
                  </th>
                  {/* Right after the name, so the "not updated" remarks are in view without scrolling. */}
                  {c.field === "candidate_name" && (
                    <th className={`${th} min-w-[15rem] border-r border-line`}>
                      Sheet check
                    </th>
                  )}
                </Fragment>
              ))}
              {canEdit && <th className={th} />}
            </tr>
          </thead>
          <tbody>
            {checks.map((hc) => (
              <tr key={hc.hire.id} className="border-t border-line">
                {HIRE_COLUMNS.map((c) => (
                  <Fragment key={c.field}>
                    <GridCell
                      value={(hc.hire[c.field] as string | null) ?? ""}
                      kind={c.field === "hire_date" ? "date" : "text"}
                      canEdit={canEdit}
                      label={c.label}
                      className={c.width}
                      onSave={async (v) => {
                        const r = await updateHireCellAction(
                          hc.hire.id,
                          c.field,
                          v,
                        );
                        if (r.error) return r.error;
                        onChange();
                        return null;
                      }}
                    />
                    {c.field === "candidate_name" && (
                      <td
                        className={`${td} border-r border-line ${CHECK_TONE[hc.status]}`}
                      >
                        {hc.remark}
                      </td>
                    )}
                  </Fragment>
                ))}
                {canEdit && (
                  <td className={td}>
                    <button
                      onClick={() => {
                        if (
                          !confirm(
                            `Remove ${hc.hire.candidate_name} from the hires list?`,
                          )
                        )
                          return;
                        start(async () => {
                          const r = await deleteHireAction(hc.hire.id);
                          if (r.error) setMsg({ ok: false, text: r.error });
                          onChange();
                        });
                      }}
                      className="text-xs text-ink-muted hover:text-danger"
                    >
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {canEdit && (
              <tr className="border-t-2 border-line-strong">
                {HIRE_COLUMNS.map((c) => (
                  <Fragment key={c.field}>
                    <td
                      className={`border-r border-line px-1.5 py-1 ${c.width}`}
                    >
                      {c.field === "hire_month" ? (
                        <span className="px-1 text-sm text-ink-secondary">
                          {month}
                        </span>
                      ) : (
                        <input
                          type={c.field === "hire_date" ? "date" : "text"}
                          value={draft[c.field] ?? ""}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              [c.field]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) =>
                            e.key === "Enter" &&
                            document.getElementById("add-hire")?.click()
                          }
                          placeholder={
                            c.field === "candidate_name"
                              ? "+ Candidate name"
                              : c.label
                          }
                          aria-label={`New hire: ${c.label}`}
                          className="w-full rounded border border-dashed border-line-strong bg-surface px-1.5 py-1 text-sm outline-none placeholder:text-ink-muted focus:border-solid focus:border-accent"
                        />
                      )}
                    </td>
                    {c.field === "candidate_name" && (
                      <td className="border-r border-line" />
                    )}
                  </Fragment>
                ))}
                <td className="px-1.5 py-1">
                  <button
                    id="add-hire"
                    disabled={
                      pending ||
                      !draft.candidate_name?.trim() ||
                      !draft.company_name?.trim()
                    }
                    onClick={() =>
                      start(async () => {
                        const r = await addHireAction({
                          ...draft,
                          hire_month: month,
                        });
                        if (r.error)
                          return setMsg({ ok: false, text: r.error });
                        setDraft({});
                        setMsg(null);
                        onChange();
                      })
                    }
                    className="rounded bg-accent px-3 py-1 text-sm font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    Add hire
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {msg && (
        <p className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
      {sheetHired.length > 0 && (
        <section className="flex flex-col gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Marked Hired in sheets — no hire date yet{" "}
              <span className="font-normal text-ink-secondary">
                ({sheetHired.length})
              </span>
            </h2>
            <p className="text-xs text-ink-secondary">
              These were marked Hired before hire dates were recorded, so they
              aren&apos;t counted in any month.
              {canEdit
                ? " Enter the hire date and click Add — it's counted in that month."
                : " Sign in to add their dates."}
            </p>
          </div>
          <div className="max-h-[24rem] overflow-auto rounded-lg border border-line bg-surface">
            <table className="w-full">
              <thead className="sticky top-0 bg-surface-hover">
                <tr>
                  {[
                    "Candidate",
                    "Company",
                    "Role",
                    "Recruiter",
                    "Interviewer",
                    "Hire date",
                  ].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sheetHired.map((c) =>
                  canEdit ? (
                    <SheetHiredRow key={c.id} c={c} onChange={onChange} />
                  ) : (
                    <tr key={c.id} className="border-t border-line">
                      <td className={`${td} font-medium text-ink`}>{c.name}</td>
                      <td className={td}>{c.company}</td>
                      <td className={td}>{c.role ?? "-"}</td>
                      <td className={td}>{c.recruiter ?? "-"}</td>
                      <td className={td}>{c.interviewer ?? "-"}</td>
                      <td className={td}>-</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {canEdit && (
        <details className="rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">
            Paste hires from a sheet
          </summary>
          <div className="flex flex-col gap-2 border-t border-line p-4">
            <p className="text-xs text-ink-secondary">
              Columns in this order: Name, Mobile, Mail ID, Company, Position,
              Recruiter, Interviewer. A month line like &quot;Nov&quot; and a
              header row are skipped; &quot;No&quot; means nobody. Hires already
              in {monthLabel(month)} are skipped.
            </p>
            <textarea
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              rows={6}
              placeholder={
                "Krishna Kumar Singh\t7070771437\tkrishna@…\tTrace\tPython Developer\tGopi\tGopi"
              }
              className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 font-mono text-xs text-ink outline-none focus:border-accent"
            />
            <button
              disabled={pending || !paste.trim()}
              onClick={() =>
                start(async () => {
                  const r = await importHiresAction(month, paste);
                  if (r.error) return setMsg({ ok: false, text: r.error });
                  setMsg({
                    ok: true,
                    text: `Added ${r.added} hire${r.added === 1 ? "" : "s"}${r.skipped ? ` · ${r.skipped} already in the list` : ""}.`,
                  });
                  setPaste("");
                  onChange();
                })
              }
              className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-60"
            >
              {pending ? "Adding…" : `Add to ${monthLabel(month)}`}
            </button>
          </div>
        </details>
      )}
    </div>
  );
}

export default function KpiPage() {
  const [month, setMonth] = useState(thisMonth);
  const [tab, setTab] = useState<Tab>("psm");
  const [filters, setFilters] = useState<Filters>({});
  const [data, setData] = useState<{
    result: KpiResult;
    ready: boolean;
    canEdit: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await getKpiAction(month, filters);
    setLoading(false);
    if ("error" in r) setError(r.error);
    else {
      setError(null);
      setData(r);
    }
  }, [month, filters]);
  useEffect(() => {
    load();
  }, [load]);

  const r = data?.result;
  const both = r
    ? r.psmBreakdown.reduce((n, b) => n + b.companies, 0) -
      r.psm.companies.length
    : 0;
  const setFilter = (k: keyof Filters, v: string) =>
    setFilters((f) => ({ ...f, [k]: v || undefined }));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-secondary">
          Month
          <input
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className={selectClass}
          />
        </label>
        <div className="inline-flex rounded-lg border border-line bg-surface-hover p-1">
          {(
            [
              ["psm", "PSM Team"],
              ["overall", "Overall Team"],
              ["hires", "Hires list"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === k ? "bg-surface text-ink shadow-sm" : "text-ink-secondary hover:text-ink"}`}
            >
              {l}
              {k === "hires" && r ? (
                <span className="ml-1 text-ink-muted">
                  ({r.quality.hireChecks.length})
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {loading && r && <Skeleton className="h-2 w-24 rounded-full" />}
      </div>

      {data && !data.ready && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-ink">
          One database step is pending: run{" "}
          <code>migrations/022_kpi_hires_and_position_history.sql</code> in the
          Supabase SQL editor. Until then the Hires list is empty, so placements
          show 0.
        </p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {loading && !r && <KpiSkeleton />}

      {r && tab !== "hires" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filters.company ?? ""}
              onChange={(e) => setFilter("company", e.target.value)}
              className={selectClass}
              aria-label="Company"
            >
              <option value="">All companies</option>
              {r.options.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={filters.member ?? ""}
              onChange={(e) => setFilter("member", e.target.value)}
              className={selectClass}
              aria-label="Team member"
            >
              <option value="">All team members</option>
              {r.options.members.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <select
              value={filters.position ?? ""}
              onChange={(e) => setFilter("position", e.target.value)}
              className={`${selectClass} max-w-[18rem]`}
              aria-label="Position"
            >
              <option value="">All positions</option>
              {r.options.positions.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
            <select
              value={filters.status ?? ""}
              onChange={(e) => setFilter("status", e.target.value)}
              className={selectClass}
              aria-label="Position status"
            >
              <option value="">All position statuses</option>
              {(Object.keys(POSITION_CATEGORY_LABEL) as PositionCategory[]).map(
                (c) => (
                  <option key={c} value={c}>
                    {POSITION_CATEGORY_LABEL[c]}
                  </option>
                ),
              )}
            </select>
            {Object.values(filters).some(Boolean) && (
              <button
                onClick={() => setFilters({})}
                className="text-sm text-accent hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-ink-secondary">
            <b className="text-ink">{monthLabel(r.month)}:</b>{" "}
            {r.overall.companies.length} companies worked on by the overall
            team.{" "}
            <b className="text-ink">
              PSM: {r.psm.companies.length} unique companies
            </b>{" "}
            —{" "}
            {r.psmBreakdown.map((b) => `${b.member} ${b.companies}`).join(", ")}
            {both > 0 ? `, ${both} worked on by both (counted once)` : ""}.{" "}
            {r.overall.companies.length - r.psm.companies.length} companies
            without PSM involvement.
          </div>

          {tab === "psm" ? (
            <ScopeView
              s={r.psm}
              label="PSM"
              result={r}
              canEdit={data!.canEdit}
              onChange={load}
            />
          ) : (
            <ScopeView
              s={r.overall}
              label="all"
              result={r}
              canEdit={data!.canEdit}
              onChange={load}
            />
          )}

          <details className="rounded-lg border border-line bg-surface text-sm">
            <summary className="cursor-pointer px-4 py-3 font-medium text-ink">
              How these are counted · data checks
            </summary>
            <div className="flex flex-col gap-2 border-t border-line px-4 py-3 text-ink-secondary">
              <p>
                <b className="text-ink">Companies worked on:</b> companies
                where interviews were taken that month (by the interview date),
                plus the companies of the month&apos;s hires.{" "}
                <b className="text-ink">PSM</b> = those where Gopichand or Hari
                Priya took an interview (or is on a hire) — each company once.
                Test companies (Xyz, ZZ …) are left out.
              </p>
              <p>
                <b className="text-ink">Placements</b> come from the Hires list.
                A sheet changing to Hired adds the hire there automatically, in
                the month it changed; dates can be corrected by hand. Selected
                candidates aren&apos;t placements.
              </p>
              <p>
                <b className="text-ink">Openings filled (KPI 2):</b> the
                month&apos;s hires ÷ the openings of the positions they were
                hired into (each position once).
              </p>
              <p>
                <b className="text-ink">Positions</b> are the Main tab&apos;s
                JDs. Closed = filled (&quot;ID &amp; Hired&quot;, or hires
                covering every opening); &quot;Requirement Closed&quot; /
                &quot;ID &amp; Not Hired&quot; end a position without filling
                it. A closure counts in the month it happened — a date set by
                hand on this page first, else the JD&apos;s status history
                {r.quality.historyFrom
                  ? ` (recorded since ${new Date(r.quality.historyFrom).toLocaleDateString("en-IN")})`
                  : " (recorded once the database step is done)"}{" "}
                or by its hires — so a JD worked on in one month and closed the
                next counts as a closure in the second. Closed JDs with neither
                are listed separately, not guessed.
              </p>
              <p>
                <b className="text-ink">Profiles considered (KPI 4):</b> only
                profiles sent to the company, one per candidate per company, in
                the month they were sent. The share date is the day the sync
                first saw the profile shared; for earlier profiles, the date of
                its Company Sheet batch (batches are separated by a blank row
                and dated by their latest tech interview). Profiles with no
                share date aren&apos;t counted. PSM = the ones Gopichand or
                Hari Priya called or interviewed.
              </p>
              {r.quality.sheetHiredNotListed.length > 0 && (
                <p className="text-warning">
                  {r.quality.sheetHiredNotListed.length} candidates are marked
                  Hired in a sheet but have no hire date, so they aren&apos;t
                  counted in any month — add their dates in the Hires list tab.
                </p>
              )}
              {r.quality.unmatchedJdCompanies.length > 0 && (
                <p>
                  Main-tab JDs whose company doesn&apos;t match a synced company
                  (left out): {r.quality.unmatchedJdCompanies.join(", ")}.
                </p>
              )}
            </div>
          </details>
        </>
      )}

      {r && tab === "hires" && (
        <HiresView
          month={month}
          checks={r.quality.hireChecks}
          sheetHired={r.quality.sheetHiredNotListed}
          canEdit={data!.canEdit}
          onChange={load}
        />
      )}
    </div>
  );
}
