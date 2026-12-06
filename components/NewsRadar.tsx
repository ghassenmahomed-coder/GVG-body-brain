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
  const [selId, setSelId] = useState<string | null>(null);
  const [list, setList] = useState(false);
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

  const items = useMemo(() => (data?.items ?? []).filter((it) => !hidden.includes(it.id)
    && (filter === "all" || it.sector === filter) && (!oil || it.oil === oil)), [data, hidden, filter, oil]);
  const sel = items.find((i) => i.id === selId) ?? items[0] ?? null;
  useEffect(() => { if (sel && !seen.includes(sel.id)) { const v = [...seen, sel.id]; setSeen(v); store.set("gvg_news_seen", v); } }, [sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const blips = useMemo(() => items.map((it) => {
    const s = SECTORS[it.sector];
    const h = hash(it.id);
    const ang = ((s.from + ((h % 1000) / 1000) * (s.to - s.from)) * Math.PI) / 180;
    const r = 0.3 + (1 - it.score) * 0.7;
    return { it, x: CX + Math.cos(ang) * RX * r, y: CY + Math.sin(ang) * RY * r, size: 4 + it.score * 6 };
  }), [items]);

  const pick = (it: NewsItem) => { setSelId(it.id); sound.tap(); };
  const next = () => { if (!items.length || !sel) return; const i = items.indexOf(sel); pick(items[(i + 1) % items.length]); };
  const hide = (it: NewsItem) => { const v = [...hidden, it.id]; setHidden(v); store.set("gvg_news_hidden", v); next(); };
  async function toTodoist(it: NewsItem) {
    setBusy(true);
    try {
      await api("/api/tasks", json("POST", { area: "eyes", content: `Lezen: ${it.title}`.slice(0, 480), description: `${it.url}\n\nWaarom jij: ${it.why}\nDoe: ${it.todo}\nBron: ${it.source}` }));
      setAdded((a) => [...a, it.id]); sound.done(); toast({ text: "In Todoist gezet. Je ogen lichten op tot je het afvinkt." });
      reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); }
    setBusy(false);
  }

  const counts = (s: Sector) => (data?.items ?? []).filter((i) => i.sector === s && !hidden.includes(i.id)).length;
  const oilCounts = (a: OilArea) => (data?.items ?? []).filter((i) => i.oil === a && !hidden.includes(i.id)).length;
  const okSources = data?.sources.filter((s) => s.ok).length ?? 0;

  return (
    <div className="nr" role="dialog" aria-modal="true" aria-label="Nieuwsradar">
      <div className="nr-in">
        <header className="nr-top">
          <button className="nr-back" onClick={onClose} aria-label="Terug naar je lichaam">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="wm brand nr-wm">GVG · OGEN</div>
            <div className="eyebrow">{data ? `${data.items.length} signalen · ververst ${new Date(data.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Radar zoekt…"}</div>
          </div>
          <button className="btn small" onClick={() => setList((l) => !l)} aria-pressed={list}>{list ? "Radar" : "Lijst"}</button>
        </header>

        <div className="nr-filters" role="group" aria-label="Filter">
          <button aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setOil(null); }}>Alles</button>
          {(Object.keys(SECTORS) as Sector[]).map((s) => (
            <button key={s} aria-pressed={filter === s} onClick={() => { setFilter(s); setOil(null); }}>
              <i style={{ background: SECTORS[s].color }} />{SECTORS[s].name} <small>{counts(s) || ""}</small>
            </button>
          ))}
        </div>
        {filter === "oilgas" && (
          <div className="nr-filters nr-sub" role="group" aria-label="Olie en gas per vlak">
            {(Object.keys(OIL) as OilArea[]).map((a) => (
              <button key={a} aria-pressed={oil === a} onClick={() => setOil(oil === a ? null : a)}>{OIL[a]} <small>{oilCounts(a) || ""}</small></button>
            ))}
          </div>
        )}

        {err && <div className="banner" role="alert">Radar kon geen nieuws laden: {err} <button className="btn small" onClick={() => load(true)}>Opnieuw</button></div>}

        {!list ? (
          <div className="nr-scope">
            <svg viewBox="0 0 390 340" role="img" aria-label="Drakenoog-radar met nieuws per sector">
              <defs>
                <radialGradient id="nr-iris" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#f6a15a" stopOpacity=".55" /><stop offset="60%" stopColor="#f05a2c" stopOpacity=".25" /><stop offset="100%" stopColor="#6d1a10" stopOpacity=".1" /></radialGradient>
                <clipPath id="nr-eye"><path d={EYE} /></clipPath>
              </defs>
              <path d={EYE} fill="#121014" stroke="#f05a2c" strokeWidth="3" />
              <g clipPath="url(#nr-eye)">
                <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="url(#nr-iris)" />
                {[0.33, 0.66, 1].map((k) => <ellipse key={k} cx={CX} cy={CY} rx={RX * k} ry={RY * k} fill="none" stroke="#f05a2c" strokeOpacity={0.6 - k * 0.3} />)}
                <line x1={CX - RX} y1={CY} x2={CX + RX} y2={CY} stroke="#f05a2c" strokeOpacity=".25" />
                <line x1={CX} y1={CY - RY - 20} x2={CX} y2={CY + RY + 20} stroke="#f05a2c" strokeOpacity=".25" />
                <g className="nr-sweep" style={{ transformOrigin: `${CX}px ${CY}px` }}>
                  <path d={`M${CX} ${CY} L${CX + 173} ${CY - 100} A200 200 0 0 1 ${CX + 200} ${CY}Z`} fill="#f05a2c" opacity=".22" />
                </g>
                {blips.map(({ it, x, y, size }) => {
                  const on = sel?.id === it.id, old = seen.includes(it.id);
                  return (
                    <g key={it.id} className="nr-blip" onClick={() => pick(it)}>
                      <circle cx={x} cy={y} r={size + 10} fill="transparent" />
                      {on && <circle cx={x} cy={y} r={size + 6} fill="none" stroke="#efe9dc" strokeWidth="2" className="nr-ping" />}
                      <circle cx={x} cy={y} r={size} fill={SECTORS[it.sector].color} opacity={old && !on ? 0.45 : 1} stroke="#121014" strokeWidth="2" />
                      {it.video && <path d={`M${x - 2} ${y - 3} L${x + 3} ${y} L${x - 2} ${y + 3}Z`} fill="#121014" />}
                    </g>
                  );
                })}
              </g>
              <ellipse cx={CX} cy={CY} rx="10" ry="40" fill="#121014" stroke="#f6a15a" strokeWidth="1.5" pointerEvents="none" />
              {(Object.keys(SECTORS) as Sector[]).map((s) => (
                <text key={s} x={SECTORS[s].lx} y={SECTORS[s].ly} textAnchor={SECTORS[s].anchor} fill={SECTORS[s].color} fontSize="11" fontWeight="800" letterSpacing=".06em">{SECTORS[s].name.toUpperCase()}</text>
              ))}
            </svg>
            <p className="nr-hint">{data ? "Dichter bij de pupil = belangrijker voor jou. Tik op een stip." : "Even geduld, de radar leest je bronnen…"}</p>
          </div>
        ) : (
          <div className="nr-list">
            {items.map((it) => (
              <button key={it.id} className={"nr-row" + (sel?.id === it.id ? " on" : "")} onClick={() => { pick(it); setList(false); }}>
                {it.image ? <img src={it.image} alt="" referrerPolicy="no-referrer" loading="lazy" /> : <span className="nr-ph" style={{ background: SECTORS[it.sector].color }} />}
                <span style={{ minWidth: 0 }}>
                  <span className="nr-kick" style={{ color: SECTORS[it.sector].color }}>{SECTORS[it.sector].name}{it.oil ? ` · ${OIL[it.oil]}` : ""}{it.video ? " · video" : ""}</span>
                  <span className="nr-rt">{it.title}</span>
                  <span className="note">{it.source} · {ago(it.published)}</span>
                </span>
              </button>
            ))}
            {data && !items.length && <div className="empty">Niets in dit filter.</div>}
          </div>
        )}

        {sel && (
          <article className="nr-card">
            <div className="nr-head">
              {sel.image
                ? <a href={sel.url} target="_blank" rel="noopener noreferrer" className="nr-img"><img src={sel.image} alt="" referrerPolicy="no-referrer" />{sel.video && <span className="nr-play" aria-label="Video">▶</span>}</a>
                : <span className="nr-img nr-ph" style={{ background: `linear-gradient(160deg, ${SECTORS[sel.sector].color}, #0d1c6b)` }} />}
              <div style={{ minWidth: 0 }}>
                <div className="nr-kick" style={{ color: SECTORS[sel.sector].color }}>{SECTORS[sel.sector].name}{sel.oil ? ` · ${OIL[sel.oil]}` : ""}{sel.video ? " · video" : ""}</div>
                <h2 className="nr-title">{sel.title}</h2>
                <div className="note">{sel.source} · {ago(sel.published)}</div>
              </div>
            </div>
            {sel.summary && <p className="nr-sum">{sel.summary.length > 220 ? sel.summary.slice(0, 217) + "…" : sel.summary}</p>}
            <p className="nr-why"><b>Waarom jij:</b> {sel.why} <b>Doe:</b> {sel.todo}</p>
            <div className="nr-act">
              <button className="btn primary" disabled={busy || added.includes(sel.id)} onClick={() => toTodoist(sel)}>{added.includes(sel.id) ? "✓ In Todoist" : "+ Todoist"}</button>
              <a className="btn" href={sel.url} target="_blank" rel="noopener noreferrer">{sel.video ? "Kijk" : "Lees"}</a>
              <button className="btn" onClick={next}>Volgende ›</button>
              <button className="btn nr-x" onClick={() => hide(sel)} aria-label="Niet interessant, verbergen">✕</button>
            </div>
            <div className="nr-foot">
              <span>{items.filter((i) => seen.includes(i.id)).length} van {items.length} bekeken</span>
              <button onClick={onWatchlist}>Jouw kijk- en leeslijst</button>
              <button onClick={() => load(true)} title={data ? data.sources.filter((s) => !s.ok).map((s) => s.name).join(", ") : ""}>{okSources}/{data?.sources.length ?? 0} bronnen · ververs</button>
            </div>
          </article>
        )}
        {data && !sel && !err && <div className="empty">Geen nieuws in dit filter. Kies een ander vlak.</div>}
      </div>
    </div>
  );
}
