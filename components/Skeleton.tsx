// Skeleton shimmer placeholders (2026-12-05): grey blocks shaped like the
// content that's loading, with a light band sweeping across (see .skeleton in
// globals.css). Widths vary row to row so it reads like real text, not bars.

const WIDTHS = ["w-[72%]", "w-[55%]", "w-[85%]", "w-[40%]", "w-[64%]", "w-[48%]", "w-[78%]", "w-[60%]"];
const widthAt = (i: number) => WIDTHS[i % WIDTHS.length];

/** One shimmering block. Size it with className (h-*, w-*, rounded-*). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/** Placeholder table rows: one bar per column, widths varied like real text. */
export function SkeletonRows({ colSpan, rows = 6 }: { colSpan: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} aria-hidden>
          {Array.from({ length: colSpan }, (_, c) => (
            <td key={c} className="border-b border-line px-4 py-3">
              <Skeleton className={`h-3.5 ${c === 0 ? "w-[80%] min-w-24" : widthAt(r * 3 + c)} min-w-8`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

/** A card's worth of placeholder: a title line and a few text lines. */
export function SkeletonCard({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden className={`rounded-lg border border-line bg-surface px-5 py-4 ${className}`}>
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className="mt-3 h-7 w-20" />
      {Array.from({ length: Math.max(0, lines - 2) }, (_, i) => (
        <Skeleton key={i} className={`mt-3 h-3 ${widthAt(i + 1)}`} />
      ))}
    </div>
  );
}

/** A generic block of content loading: a heading bar, then text lines. */
export function SkeletonBlock({ lines = 5, label = "Loading" }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3 py-2">
      <Skeleton className="h-5 w-48" />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-3.5 ${widthAt(i)}`} />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

/** A chart card loading: a title and bars of varied lengths. */
export function SkeletonChart({ bars = 6 }: { bars?: number }) {
  return (
    <div role="status" aria-label="Loading" className="rounded-lg border border-line bg-surface p-5">
      <Skeleton className="h-4 w-56" />
      <div className="mt-5 flex flex-col gap-3">
        {Array.from({ length: bars }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-3 w-28 shrink-0" />
            <Skeleton className={`h-5 ${widthAt(i + 2)}`} />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
