"use client";

import { Braces } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import type { Suggestion } from "@/lib/workflow/outputs";
import { controlStyles } from "../ui/field";

/** The part of a template being typed just before the cursor, such as "form.out" in "Halo {{form.out". */
const OPEN_TEMPLATE = /\{\{\s*([\w.-]*)$/;

type Props = {
  label: string;
  hideLabel?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  value: string;
  onChange: (value: string) => void;
  suggestions: Suggestion[];
  rows?: number;
  code?: boolean;
  maxLength?: number;
  placeholder?: string;
};

/** A text field that offers data from earlier steps as soon as someone types {{. */
export function TemplateField({ label, hideLabel, hint, error, value, onChange, suggestions, rows, code, maxLength, placeholder }: Props) {
  const id = useId();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const words = query?.toLowerCase() ?? "";
  const matches = query === null ? [] : suggestions.filter((s) => s.value.toLowerCase().includes(words) || s.from.toLowerCase().includes(words)).slice(0, 40);
  const open = query !== null;
  const current = Math.min(active, matches.length - 1);

  const readCursor = () => {
    const el = field.current!;
    setQuery(OPEN_TEMPLATE.exec(el.value.slice(0, el.selectionStart ?? 0))?.[1] ?? null);
    setActive(0);
  };

  /** Writes into the field and puts the cursor back, which React would otherwise move to the end. */
  const write = (next: string, cursor: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(cursor, cursor);
    });
  };

  const insert = (suggestion: Suggestion) => {
    const cursor = field.current?.selectionStart ?? value.length;
    const before = value.slice(0, cursor).replace(OPEN_TEMPLATE, "");
    const after = value.slice(cursor).replace(/^[\w.-]*\s*\}\}/, "");
    const text = `${before}{{${suggestion.value}}}`;
    write(text + after, text.length);
    setQuery(null);
  };

  const startTemplate = () => {
    const cursor = field.current?.selectionStart ?? value.length;
    write(`${value.slice(0, cursor)}{{${value.slice(cursor)}`, cursor + 2);
    setQuery("");
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      setQuery(null);
    } else if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const next = (current + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      setActive(next);
      document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (matches[current] && (event.key === "Enter" || event.key === "Tab")) {
      event.preventDefault();
      insert(matches[current]);
    }
  };

  // A template that is still being typed is unfinished, not wrong.
  const shownError = open ? undefined : error;
  const describedBy = [hint && `${id}-hint`, shownError && `${id}-error`].filter(Boolean).join(" ");
  const shared = {
    id, ref: field, value, maxLength, placeholder, spellCheck: false, autoComplete: "off",
    role: "combobox", "aria-autocomplete": "list", "aria-expanded": open, "aria-controls": `${id}-list`,
    ...(open && matches.length && { "aria-activedescendant": `${id}-${current}` }),
    ...(describedBy && { "aria-describedby": describedBy }),
    ...(shownError && { "aria-invalid": true }),
    onChange: (event: { target: { value: string } }) => { onChange(event.target.value); readCursor(); },
    onClick: readCursor,
    onKeyDown,
    onBlur: () => setQuery(null),
    className: cn(controlStyles, "text-sm", code && "font-mono", rows ? "block min-h-0 resize-y py-2 leading-relaxed" : "h-10"),
  } as const;

  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between gap-3">
        <label htmlFor={id} className={cn("font-medium", hideLabel && "sr-only")}>{label}</label>
        {suggestions.length > 0 && (
          // onMouseDown keeps the cursor in the field, so the template lands where the person was typing.
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={startTemplate} className="ml-auto inline-flex items-center gap-1 rounded text-sm text-muted underline underline-offset-4 hover:text-ink" aria-label={`Sisipkan data ke ${label}`}>
            <Braces className="size-3.5" aria-hidden />Sisipkan data
          </button>
        )}
      </div>
      <div className="relative">
        {rows ? <textarea rows={rows} {...shared} /> : <input type="text" {...shared} />}
        {open && (
          <ul id={`${id}-list`} role="listbox" aria-label="Data yang tersedia" className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border bg-paper py-1 shadow-lg">
            {matches.map((s, i) => (
              <li key={s.value} id={`${id}-${i}`} role="option" aria-selected={i === current} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(s)} onMouseMove={() => setActive(i)} className={cn("cursor-pointer px-3 py-1.5", i === current && "bg-mist")}>
                <span className="block font-mono text-sm break-all">{s.value}</span>
                <span className="block truncate text-sm text-muted">{s.from}{s.example !== undefined && `, contoh: ${s.example}`}</span>
              </li>
            ))}
            {!matches.length && <li className="px-3 py-2 text-sm text-muted">{suggestions.length ? "Tidak ada data yang cocok." : "Belum ada data. Sambungkan langkah ini dulu."}</li>}
          </ul>
        )}
      </div>
      {hint && <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>}
      {shownError && <p id={`${id}-error`} className="text-sm font-medium text-fail">{shownError}</p>}
    </div>
  );
}
