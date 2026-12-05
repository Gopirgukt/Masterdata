"use client";

import { useRef, useState, useTransition } from "react";
import { to12h, to24h } from "@/lib/time12h";

// One cell of the Workspace's sheet-style grids (candidates, companies/JDs).
// Dropdowns save on pick; everything else turns into an input on click and
// saves on Enter or when you click away (Esc cancels).

export type CellKind = "text" | "long" | "date" | "time" | "rating" | "number" | "url" | "select" | "suggest";

const cellInput = "w-full rounded border border-accent bg-surface px-1.5 py-1 text-sm text-ink outline-none ring-2 ring-accent-soft";

export function GridCell({
  value,
  kind,
  options = [],
  listId,
  canEdit,
  shown,
  className = "",
  label,
  onSave,
}: {
  value: string;
  kind: CellKind;
  options?: string[]; // select: the choices
  listId?: string; // suggest: id of a <datalist> with suggestions
  canEdit: boolean;
  shown?: string; // what read-only viewers see instead of the value (e.g. "•••")
  className?: string; // width / sticky
  label: string;
  onSave: (v: string) => Promise<string | null>; // resolves to an error message, or null when saved
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cancelled = useRef(false); // Esc: the blur that follows must not save
  const saving = useRef(false); // Enter already saved: don't save again on blur

  const save = (v: string) => {
    if (v.trim() === value) {
      setEditing(false);
      setError(null);
      return;
    }
    if (saving.current) return;
    saving.current = true;
    start(async () => {
      const err = await onSave(v);
      saving.current = false;
      if (err) return setError(err);
      setError(null);
      setEditing(false);
    });
  };
  const td = `border-r border-line px-1.5 py-1 align-top text-sm ${className} ${pending ? "opacity-50" : ""} ${error ? "bg-danger/10" : ""}`;
  const err = error && <div className="mt-0.5 whitespace-normal text-xs text-danger">{error}</div>;
  const link = (
    <a href={value} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-accent hover:underline">
      Open link
    </a>
  );

  if (!canEdit)
    return (
      <td className={`${td} px-2 py-1.5`}>
        <div className={kind === "long" ? "line-clamp-2 max-w-[20rem] whitespace-normal" : "max-w-[14rem] truncate whitespace-nowrap"} title={value}>
          {kind === "url" && value ? link : (shown ?? value)}
        </div>
      </td>
    );

  if (kind === "select") {
    return (
      <td className={td}>
        <select
          value={value}
          disabled={pending}
          aria-label={label}
          onChange={(e) => save(e.target.value)}
          className="w-full cursor-pointer rounded border border-transparent bg-transparent px-1 py-1 text-sm text-ink hover:border-line-strong focus:border-accent focus:outline-none"
        >
          <option value="">—</option>
          {/* A value brought over from a sheet that isn't in the list stays selectable. */}
          {value && !options.includes(value) && <option value={value}>{value}</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {err}
      </td>
    );
  }

  if (editing) {
    const common = {
      autoFocus: true,
      disabled: pending,
      className: cellInput,
      "aria-label": label,
      onBlur: () => {
        if (cancelled.current) cancelled.current = false;
        else save(draft);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") save(draft);
        if (e.key === "Escape") {
          cancelled.current = true;
          setError(null);
          setEditing(false);
        }
      },
    };
    let input;
    if (kind === "date") input = <input type="date" value={draft} onChange={(e) => setDraft(e.target.value)} {...common} />;
    else if (kind === "time")
      input = <input type="time" value={to24h(draft)} onChange={(e) => setDraft(e.target.value ? to12h(e.target.value) : "")} {...common} />;
    else if (kind === "rating")
      input = <input type="number" min={0} max={5} step={0.25} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="0 – 5" {...common} />;
    else if (kind === "number") input = <input type="number" min={0} value={draft} onChange={(e) => setDraft(e.target.value)} {...common} />;
    else
      input = (
        <input value={draft} list={kind === "suggest" ? listId : undefined} onChange={(e) => setDraft(e.target.value)} maxLength={2000} {...common} />
      );
    return (
      <td className={td}>
        {input}
        {err}
      </td>
    );
  }

  return (
    <td
      className={`${td} cursor-text hover:bg-surface-hover`}
      title={value || `Click to fill ${label}`}
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      <div className={`min-h-[1.75rem] px-0.5 py-1 ${kind === "long" ? "line-clamp-2 max-w-[20rem] whitespace-normal" : "max-w-[14rem] truncate whitespace-nowrap"}`}>
        {kind === "url" && value ? link : value}
      </div>
      {err}
    </td>
  );
}
