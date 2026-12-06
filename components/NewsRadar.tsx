"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { NewsDTO, NewsItem, OilArea, Sector } from "@/lib/news";
import { api, json, type ToastMsg } from "./ui";
import { sound } from "@/lib/sound";

// The Eyes open a news radar shaped like the dragon eye: the closer a dot sits to the pupil,
// the more it matters to you. Each sector owns a quarter of the eye.
const SECTORS: Record<Sector, { name: string; color: string; from: number; to: number; lx: number; ly: number; anchor: "start" | "end" }> = {
  oilgas: { name: "Olie & gas", color: "#f05a2c", from: -88, to: -2, lx: 372, ly: 28, anchor: "end" },
  kansen: { name: "Kansen", color: "#3fbf63", from: -178, to: -92, lx: 18, ly: 28, anchor: "start" },
  local: { name: "Suriname & regio", color: "#f0c040", from: 92, to: 178, lx: 18, ly: 326, anchor: "start" },
  world: { name: "Wereld", color: "#a9b3e6", from: 2, to: 88, lx: 372, ly: 326, anchor: "end" },
};
const OIL: Record<OilArea, string> = { offshore: "Offshore", contracten: "Contracten", banen: "Banen", wetgeving: "Wetgeving", transitie: "Transitie", veiligheid: "Veiligheid" };
const CX = 195, CY = 170, RX = 145, RY = 98;
const EYE = "M8 170 Q195 -72 382 170 Q195 412 8 170Z";

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
function ago(t: number | null) {
  if (!t) return "";
  const h = Math.round((Date.now() - t) / 3600000);
  if (h < 1) return "net binnen";
  if (h < 24) return `${h} uur geleden`;
  const d = Math.round(h / 24);
  return d === 1 ? "gisteren" : `${d} dagen geleden`;
}
const store = {
  get: (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } },
  set: (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v.slice(-400))); } catch { /* private mode */ } },
};

type Props = { onClose: () => void; onWatchlist: () => void; toast: (t: ToastMsg) => void; reload: () => Promise<void> };

export default function NewsRadar({ onClose, onWatchlist, toast, reload }: Props) {
  const [data, setData] = useState<NewsDTO | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Sector | "all">("all");
  const [oil, setOil] = useState<OilArea | null>(null);
  const [selId, setSelId] = useState<string | null>(null); // the open row in the list
  const [seen, setSeen] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setErr("");
    try { setData(await api<NewsDTO>("/api/news" + (fresh ? "?fresh=1" : ""))); }
    catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); setSeen(store.get("gvg_news_seen")); setHidden(store.get("gvg_news_hidden")); }, [load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [onClose]);

  const all = useMemo(() => (data?.items ?? []).filter((it) => !hidden.includes(it.id)), [data, hidden]);
  const items = useMemo(() => all.filter((it) => (filter === "all" || it.sector === filter) && (!oil || it.oil === oil)), [all, filter, oil]);

  // The dots are only the look of the radar. You tap a zone, and its list shows below.
  const blips = useMemo(() => {
    // Draw at most 12 dots per zone so the eye stays calm; the list below always shows everything.
    const n: Record<string, number> = {};
    return all.filter((it) => (n[it.sector] = (n[it.sector] ?? 0) + 1) <= 12);
  }, [all]).map((it) => {
    const s = SECTORS[it.sector];
    const h = hash(it.id);
    const ang = ((s.from + ((h % 1000) / 1000) * (s.to - s.from)) * Math.PI) / 180;
    const r = 0.3 + (1 - it.score) * 0.7;
    return { it, x: CX + Math.cos(ang) * RX * r, y: CY + Math.sin(ang) * RY * r, size: 3 + it.score * 5 };
  });

  const zone = (s: Sector | "all") => { setFilter(s); setOil(null); setSelId(null); sound.tap(); };
  const open = (it: NewsItem) => {
    setSelId(selId === it.id ? null : it.id);
    if (!seen.includes(it.id)) { const v = [...seen, it.id]; setSeen(v); store.set("gvg_news_seen", v); }
  };
  const hide = (it: NewsItem) => { const v = [...hidden, it.id]; setHidden(v); store.set("gvg_news_hidden", v); setSelId(null); };
  async function toTodoist(it: NewsItem) {
    setBusy(true);
    try {
      await api("/api/tasks", json("POST", { area: "eyes", content: `Lezen: ${it.title}`.slice(0, 480), description: `${it.url}\n\nWaarom jij: ${it.why}\nDoe: ${it.todo}\nBron: ${it.source}` }));
      setAdded((a) => [...a, it.id]); sound.done(); toast({ text: "In Todoist gezet. Je ogen lichten op tot je het afvinkt." });
      reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); }
    setBusy(false);
  }

  const counts = (s: Sector) => all.filter((i) => i.sector === s).length;
  const oilCounts = (a: OilArea) => all.filter((i) => i.oil === a).length;
  const okSources = data?.sources.filter((s) => s.ok).length ?? 0;
  const QUAD: Record<Sector, { x: number; y: number; w: number; h: number }> = {
    oilgas: { x: CX, y: 0, w: 390 - CX, h: CY }, kansen: { x: 0, y: 0, w: CX, h: CY },
    local: { x: 0, y: CY, w: CX, h: 340 - CY }, world: { x: CX, y: CY, w: 390 - CX, h: 340 - CY },
  };
  const zoneName = filter === "all" ? "Alles, belangrijkste eerst" : SECTORS[filter].name + (oil ? ` · ${OIL[oil]}` : "");

  return (
    <div className="nr" role="dialog" aria-modal="true" aria-label="Nieuwsradar">
      <div className="nr-in">
        <header className="nr-top">
          <button className="nr-back" onClick={onClose} aria-label="Terug naar je lichaam">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="wm brand nr-wm">GVG · OGEN</div>
            <div className="eyebrow">{data ? `${all.length} signalen · ververst ${new Date(data.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Radar zoekt…"}</div>
          </div>
        </header>

        {err && <div className="banner" role="alert">Radar kon geen nieuws laden: {err} <button className="btn small" onClick={() => load(true)}>Opnieuw</button></div>}

        <div className="nr-scope">
          <svg viewBox="0 0 390 340" role="group" aria-label="Drakenoog-radar: tik op een zone">
            <defs>
              <radialGradient id="nr-iris" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#f6a15a" stopOpacity=".55" /><stop offset="60%" stopColor="#f05a2c" stopOpacity=".25" /><stop offset="100%" stopColor="#6d1a10" stopOpacity=".1" /></radialGradient>
              <clipPath id="nr-eye"><path d={EYE} /></clipPath>
            </defs>
            <path d={EYE} fill="#121014" stroke="#f05a2c" strokeWidth="3" />
            <g clipPath="url(#nr-eye)" pointerEvents="none">
              {filter !== "all" && <rect x={QUAD[filter].x} y={QUAD[filter].y} width={QUAD[filter].w} height={QUAD[filter].h} fill={SECTORS[filter].color} opacity=".2" />}
              <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="url(#nr-iris)" />
              {[0.33, 0.66, 1].map((k) => <ellipse key={k} cx={CX} cy={CY} rx={RX * k} ry={RY * k} fill="none" stroke="#f05a2c" strokeOpacity={0.6 - k * 0.3} />)}
              <line x1="0" y1={CY} x2="390" y2={CY} stroke="#f05a2c" strokeOpacity=".45" strokeWidth="1.5" />
              <line x1={CX} y1="0" x2={CX} y2="340" stroke="#f05a2c" strokeOpacity=".45" strokeWidth="1.5" />
              <g className="nr-sweep" style={{ transformOrigin: `${CX}px ${CY}px` }}>
                <path d={`M${CX} ${CY} L${CX + 173} ${CY - 100} A200 200 0 0 1 ${CX + 200} ${CY}Z`} fill="#f05a2c" opacity=".22" />
              </g>
              {blips.map(({ it, x, y, size }) => (
                <circle key={it.id} cx={x} cy={y} r={size} fill={SECTORS[it.sector].color} stroke="#121014" strokeWidth="1.5"
                  opacity={filter !== "all" && filter !== it.sector ? 0.2 : seen.includes(it.id) ? 0.5 : 1} />
              ))}
            </g>
            <ellipse cx={CX} cy={CY} rx="10" ry="40" fill="#121014" stroke="#f6a15a" strokeWidth="1.5" pointerEvents="none" />
            {(Object.keys(SECTORS) as Sector[]).map((s) => (
              <g key={s} className="nr-zone" role="button" tabIndex={0} aria-label={`${SECTORS[s].name}, ${counts(s)} berichten`} aria-pressed={filter === s}
                onClick={() => zone(filter === s ? "all" : s)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); zone(filter === s ? "all" : s); } }}>
                <rect x={QUAD[s].x} y={QUAD[s].y} width={QUAD[s].w} height={QUAD[s].h} fill="transparent" />
                <text x={SECTORS[s].lx} y={SECTORS[s].ly} textAnchor={SECTORS[s].anchor} fill={SECTORS[s].color} fontSize="12" fontWeight="800" letterSpacing=".06em" opacity={filter === "all" || filter === s ? 1 : 0.45}>
                  {SECTORS[s].name.toUpperCase()} · {counts(s)}
                </text>
              </g>
            ))}
          </svg>
          <p className="nr-hint">{data ? "Tik op een zone van het oog om alles daarin te zien." : "Even geduld, de radar leest je bronnen…"}</p>
        </div>

        <div className="nr-filters" role="group" aria-label="Zone">
          <button aria-pressed={filter === "all"} onClick={() => zone("all")}>Alles</button>
          {(Object.keys(SECTORS) as Sector[]).map((s) => (
            <button key={s} aria-pressed={filter === s} onClick={() => zone(s)}>
              <i style={{ background: SECTORS[s].color }} />{SECTORS[s].name} <small>{counts(s) || ""}</small>
            </button>
          ))}
        </div>
        {filter === "oilgas" && (
          <div className="nr-filters nr-sub" role="group" aria-label="Olie en gas per vlak">
            {(Object.keys(OIL) as OilArea[]).map((a) => (
              <button key={a} aria-pressed={oil === a} onClick={() => { setOil(oil === a ? null : a); setSelId(null); }}>{OIL[a]} <small>{oilCounts(a) || ""}</small></button>
            ))}
          </div>
        )}

        <div className="sec-h"><h2 className="nr-zh">{zoneName}</h2><span className="note">{items.length} berichten · {items.filter((i) => seen.includes(i.id)).length} bekeken</span></div>
        <div className="nr-list">
          {items.map((it) => {
            const on = selId === it.id;
            return (
              <div key={it.id} className={"nr-item" + (on ? " on" : "") + (seen.includes(it.id) && !on ? " seen" : "")}>
                <button className="nr-row" onClick={() => open(it)} aria-expanded={on}>
                  {it.image ? <img src={it.image} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="nr-ph" style={{ background: `linear-gradient(160deg, ${SECTORS[it.sector].color}, #0d1c6b)` }} />}
                  <span style={{ minWidth: 0 }}>
                    <span className="nr-kick" style={{ color: SECTORS[it.sector].color }}>{SECTORS[it.sector].name}{it.oil ? ` · ${OIL[it.oil]}` : ""}{it.video ? " · video" : ""}</span>
                    <span className="nr-rt">{it.title}</span>
                    <span className="note">{it.source} · {ago(it.published)}</span>
                  </span>
                </button>
                {on && (
                  <div className="nr-more">
                    {it.summary && <p className="nr-sum">{it.summary.length > 260 ? it.summary.slice(0, 257) + "…" : it.summary}</p>}
                    <p className="nr-why"><b>Waarom jij:</b> {it.why} <b>Doe:</b> {it.todo}</p>
                    <div className="nr-act">
                      <button className="btn primary" disabled={busy || added.includes(it.id)} onClick={() => toTodoist(it)}>{added.includes(it.id) ? "✓ In Todoist" : "+ Todoist"}</button>
                      <a className="btn" href={it.url} target="_blank" rel="noopener noreferrer">{it.video ? "Kijk" : "Lees"}</a>
                      <button className="btn nr-x" onClick={() => hide(it)} aria-label="Niet interessant, verbergen">✕</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {data && !items.length && <div className="empty">Niets in deze zone. Kies een andere.</div>}
        </div>

        <div className="nr-foot">
          <button onClick={onWatchlist}>Jouw kijk- en leeslijst</button>
          <button onClick={() => load(true)}>{okSources}/{data?.sources.length ?? 0} bronnen · ververs</button>
        </div>
        {data && data.sources.some((s) => !s.ok) && <p className="note" style={{ margin: 0 }}>Werkt nu niet: {data.sources.filter((s) => !s.ok).map((s) => s.name).join(", ")}</p>}
      </div>
    </div>
  );
}
