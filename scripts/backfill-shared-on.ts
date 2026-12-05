/**
 * One-time fill of candidates.shared_on (migration 024) from the Company
 * Sheets. The team adds shared profiles in batches with a blank row between
 * batches; each batch is dated by its candidates' latest tech interview (or
 * call) date — profiles go out after the batch's last interview. Dates far
 * from the rest of their batch (typos like 1846) are ignored. Only fills
 * empty shared_on values; dates stamped by the sync are never overwritten.
 *
 * Reads the sheets through Google's public CSV export, so only sheets shared
 * as "anyone with the link" are covered.
 *
 * Usage:
 *   npx tsx scripts/backfill-shared-on.ts            (dry run: prints counts)
 *   npx tsx scripts/backfill-shared-on.ts --write    (saves the dates)
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { isTestCompany } from "@/lib/kpi/compute";

type Cand = { id: string; company_id: string; name: string | null; phone: string | null; tech_screening_date: string | null; call_date: string | null; shared_on: string | null };

const write = process.argv.includes("--write");
const supabase = createAdminClient();
const phoneKey = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);
const nameKey = (n: string | null | undefined) => (n ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const TAB_RE = /\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*", gid: "(\d+)"/g;

/** CSV → rows, keeping blank rows (they separate the batches). */
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field.replace(/\r$/, "")]);
  return rows;
}

/** The batch's share date: its latest interview/call date, ignoring outliers. */
function batchDate(dates: string[]): string | null {
  if (!dates.length) return null;
  const sorted = [...dates].sort();
  const median = Date.parse(sorted[Math.floor(sorted.length / 2)]);
  const near = sorted.filter((d) => Math.abs(Date.parse(d) - median) <= 21 * 864e5);
  return near.at(-1) ?? null;
}

async function main() {
  const cands = await fetchAllRows<Cand>((s, e) =>
    supabase.from("candidates").select("id, company_id, name, phone, tech_screening_date, call_date, shared_on").range(s, e),
  );
  const byCompany = new Map<string, Cand[]>();
  for (const c of cands) byCompany.set(c.company_id, [...(byCompany.get(c.company_id) ?? []), c]);
  const { data: companies } = await supabase.from("companies").select("id, name, company_sheet_id").not("company_sheet_id", "is", null);

  const dates = new Map<string, string>(); // candidate id → share date
  const unreadable: string[] = [];
  let batches = 0;
  for (const co of companies ?? []) {
    if (isTestCompany(co.name)) continue;
    const html = await (await fetch(`https://docs.google.com/spreadsheets/d/${co.company_sheet_id}/htmlview`)).text();
    const tabs = [...html.matchAll(TAB_RE)].map((m) => m[2]);
    if (!tabs.length) {
      unreadable.push(co.name);
      continue;
    }
    const mine = byCompany.get(co.id) ?? [];
    for (const gid of tabs) {
      const t = csvRows(await (await fetch(`https://docs.google.com/spreadsheets/d/${co.company_sheet_id}/export?format=csv&gid=${gid}`)).text());
      const head = (t[0] ?? []).map((x) => x.trim().toLowerCase());
      const ni = head.indexOf("name");
      const pi = head.findIndex((x) => /mobile|phone/.test(x));
      if (ni < 0) continue;
      let batch: Cand[] = [];
      const flush = () => {
        if (!batch.length) return;
        batches++;
        const d = batchDate(batch.map((c) => c.tech_screening_date ?? c.call_date).filter((x): x is string => !!x));
        if (d) for (const c of batch) if (!dates.has(c.id)) dates.set(c.id, d);
        batch = [];
      };
      for (const r of t.slice(1)) {
        if (!r.some((x) => x.trim())) {
          flush();
          continue;
        }
        const name = (r[ni] ?? "").trim();
        if (!name) continue;
        const p = pi >= 0 ? phoneKey(r[pi]) : "";
        const c = (p && mine.find((m) => phoneKey(m.phone) === p)) || mine.find((m) => nameKey(m.name) === nameKey(name));
        if (c) batch.push(c);
      }
      flush();
    }
  }

  const toSet = [...dates].filter(([id]) => !cands.find((c) => c.id === id)?.shared_on);
  console.log(`${companies?.length ?? 0} Company Sheets, ${batches} batches, ${dates.size} profiles dated, ${toSet.length} to fill.`);
  if (unreadable.length) console.log(`Not readable (not shared as "anyone with the link"): ${unreadable.join(", ")}`);
  if (!write) {
    console.log("Dry run — add --write to save.");
    return;
  }
  const byDate = new Map<string, string[]>();
  for (const [id, d] of toSet) byDate.set(d, [...(byDate.get(d) ?? []), id]);
  for (const [d, ids] of byDate)
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabase.from("candidates").update({ shared_on: d }).in("id", ids.slice(i, i + 200)).is("shared_on", null);
      if (error) throw new Error(error.message);
    }
  console.log(`Saved ${toSet.length} share dates.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
