"use client";
import { useEffect, useRef, useState } from "react";

export function Sheet({ title, eyebrow, onClose, children }: { title: string; eyebrow?: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("keydown", k); prev?.focus?.(); };
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="sheet-head">
          <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h2>{title}</h2></div>
          <button className="x" aria-label="Close" ref={ref} onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </>
  );
}

export function Stepper({ id, label, value, step, onChange }: { id: string; label: string; value: number; step: number; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.max(0, Math.round(v * 10) / 10));
  return (
    <div className="step">
      <label className="lab" htmlFor={id}>{label}</label>
      <div className="ctl">
        <button type="button" aria-label={`Less ${label}`} onClick={() => set(value - step)}>−</button>
        <input id={id} inputMode="decimal" value={value} onChange={(e) => set(parseFloat(e.target.value.replace(",", ".")) || 0)} />
        <button type="button" aria-label={`More ${label}`} onClick={() => set(value + step)}>+</button>
      </div>
    </div>
  );
}

export type ToastMsg = { text: string; kind?: "pb" | "bad"; undo?: () => void } | null;
export function Toast({ msg, clear }: { msg: ToastMsg; clear: () => void }) {
  useEffect(() => { if (!msg) return; const t = setTimeout(clear, msg.undo ? 5000 : 2800); return () => clearTimeout(t); }, [msg, clear]);
  return (
    <div aria-live="polite">
      {msg && (
        <div className={"toast" + (msg.kind ? " " + msg.kind : "")}>
          <span>{msg.text}</span>
          {msg.undo && <button onClick={() => { msg.undo!(); clear(); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (r.status === 401) { location.href = "/login"; throw new Error("Locked"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j as T;
}
export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// "When" for a Todoist task: pick a date and time, or type it in words ("elke maandag", "morgen 9:00").
export function DueField({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const m = value.match(/^(\d{4}-\d{2}-\d{2})(?: (\d{1,2}:\d{2}))?$/);
  const [date, setDate] = useState(m ? m[1] : "");
  const [time, setTime] = useState(m?.[2] ?? "");
  const [words, setWords] = useState(m ? "" : value);
  const push = (d: string, t: string, w: string) => onChange(w.trim() ? w : d ? (t ? `${d} ${t}` : d) : "");
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="due">
        <input id={id} type="date" value={date} aria-label="Datum" onChange={(e) => { setDate(e.target.value); setWords(""); push(e.target.value, time, ""); }} />
        <input type="time" value={time} aria-label="Tijd" onChange={(e) => { setTime(e.target.value); setWords(""); push(date, e.target.value, ""); }} disabled={!date} />
        {(date || words) && <button type="button" className="btn small" onClick={() => { setDate(""); setTime(""); setWords(""); onChange(""); }}>Wis</button>}
      </div>
      <input aria-label={`${label} in woorden`} value={words} placeholder={placeholder ?? "of in woorden: morgen 9:00, elke maandag"}
        onChange={(e) => { setWords(e.target.value); if (e.target.value) { setDate(""); setTime(""); } push("", "", e.target.value); }} />
    </div>
  );
}

// A quick sideways flick on the figure swaps the skin; a slow drag still turns the 3D body.
// Switching skins takes a deliberate flick: long (at least 40% of the figure's width), quick and level.
// A slow drag still just turns the figure, and a short or wobbly move does nothing.
export function useSwipe(onLeft?: () => void, onRight?: () => void) {
  const start = useRef<{ x: number; y: number; t: number; id: number } | null>(null);
  const down = useRef(0);
  return {
    onPointerDownCapture: (e: React.PointerEvent) => {
      down.current += 1;
      start.current = down.current === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
    },
    onPointerCancelCapture: () => { down.current = Math.max(0, down.current - 1); start.current = null; },
    onPointerUpCapture: (e: React.PointerEvent) => {
      down.current = Math.max(0, down.current - 1);
      const s = start.current; start.current = null;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y, dt = performance.now() - s.t;
      const need = Math.max(120, e.currentTarget.getBoundingClientRect().width * 0.4);
      if (Math.abs(dx) < need || Math.abs(dy) > Math.abs(dx) * 0.35 || dt > 400 || Math.abs(dx) / dt < 0.5) return;
      if (dx < 0) onLeft?.(); else onRight?.();
    },
  };
}

export type Skin = "body" | "work" | "offshore";
const SKINS: { id: Skin; label: string }[] = [{ id: "body", label: "Body" }, { id: "work", label: "Work" }, { id: "offshore", label: "Offshore" }];
// Dots under the figure: Body, Work, and the offshore gear that unlocks after the GranMorgu boss fight.
export function SkinPager({ current, onGo, offshoreUnlocked = false }: { current: Skin; onGo: (s: Skin) => void; offshoreUnlocked?: boolean }) {
  return (
    <div className="skins" role="group" aria-label="Skins. Flick the figure sideways to switch.">
      {SKINS.map((s) => {
        const locked = s.id === "offshore" && !offshoreUnlocked;
        return (
          <button key={s.id} aria-pressed={current === s.id} disabled={locked} onClick={() => onGo(s.id)} title={locked ? "Unlocks after the GranMorgu boss fight" : undefined}>
            <i />{s.label}{locked && <small> locked</small>}
          </button>
        );
      })}
    </div>
  );
}
