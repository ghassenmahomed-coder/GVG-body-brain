"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WEEK } from "@/lib/config";
import { WD, fmt, sod } from "@/lib/dates";
import { muscleStats, weekStart, type GymSet, type Muscle } from "@/lib/gym";
import { recovery, type CheckIn } from "@/lib/coach";
import { isoDay } from "@/lib/dates";
import { buildItems, type TodayDTO } from "@/lib/today";
import TodayView from "./TodayView";
import GymView from "./GymView";
import WorkView from "./WorkView";
import type { WorkDTO } from "@/lib/work";
import { Toast, api, type Skin, type ToastMsg } from "./ui";
import { sound } from "@/lib/sound";

function afterWork(d: Date) {
  if (WEEK.gymDays.includes(d.getDay())) return d.getDay() === 6 ? `gym from ${WEEK.workDays[6]}` : "gym";
  if (WEEK.motorDays.includes(d.getDay())) return "motorrijles from 17:00";
  return "";
}

export default function App() {
  const [view, setView] = useState<"home" | "gym" | "work">("home");
  const [work, setWork] = useState<WorkDTO | null>(null);
  const [workLoading, setWorkLoading] = useState(false);
  const [today, setToday] = useState<TodayDTO | null>(null);
  const [sets, setSets] = useState<GymSet[]>([]);
  const [checkins, setCheckins] = useState<CheckIn[]>([]);
  const [loading, setLoading] = useState(true);
  const [gymLoading, setGymLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [toast, setToast] = useState<ToastMsg>(null);
  const [now, setNow] = useState(() => new Date());
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => setSoundOn(sound.enabled()), []);

  useEffect(() => {
    const route = () => setView(location.hash === "#gym" ? "gym" : location.hash === "#work" ? "work" : "home");
    route(); window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);

  const retries = useRef(0);
  const loadTodayRef = useRef<(() => Promise<void>) | null>(null);
  const loadToday = useCallback(async () => {
    try {
      const d = await api<TodayDTO>("/api/today");
      // Keep Workout log / Check-ins errors; only replace the ones from this endpoint.
      setToday(d); setErrors((x) => [...x.filter((m) => /^(Workout log|Check-ins):/.test(m)), ...d.errors]);
      // A cold server can run out of time scanning Notion: fetch again soon so no to-do goes missing.
      if (d.todosPartial && retries.current < 3) { retries.current++; setTimeout(() => { loadTodayRef.current?.(); }, 8000); }
      else if (!d.todosPartial) retries.current = 0;
    } catch (e) { setErrors((x) => [...x.filter((m) => /^(Workout log|Check-ins):/.test(m)), (e as Error).message]); }
    setLoading(false); setNow(new Date());
  }, []);
  const loadSets = useCallback(async () => {
    try { const r = await api<{ sets: GymSet[] }>("/api/gym/sets"); setSets(r.sets); }
    catch (e) { setErrors((x) => [...x, "Workout log: " + (e as Error).message]); }
    setGymLoading(false);
  }, []);
  const loadCheckins = useCallback(async () => {
    try { const r = await api<{ checkins: CheckIn[] }>("/api/gym/checkins"); setCheckins(r.checkins); }
    catch (e) { setErrors((x) => [...x, "Check-ins: " + (e as Error).message]); }
  }, []);
  // Work – Halliburton loads the first time you open Work, and again on Refresh.
  const loadWork = useCallback(async () => {
    setWorkLoading(true);
    try { setWork(await api<WorkDTO>("/api/work")); setErrors((x) => x.filter((m) => !/^Work:/.test(m))); }
    catch (e) { setErrors((x) => [...x.filter((m) => !/^Work:/.test(m)), "Work: " + (e as Error).message]); }
    setWorkLoading(false);
  }, []);
  useEffect(() => { if (view === "work" && !work && !workLoading) loadWork(); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const goSkin = useCallback((s: Skin) => { if (s === "body") location.hash = "home"; else if (s === "work") location.hash = "work"; }, []);
  loadTodayRef.current = loadToday;
  useEffect(() => { loadToday(); loadSets(); loadCheckins(); }, [loadToday, loadSets, loadCheckins]);
  // Refresh when you come back to the app.
  useEffect(() => {
    const v = () => { if (document.visibilityState === "visible") { loadToday(); } };
    document.addEventListener("visibilitychange", v);
    // New mail, tasks and to-dos show up by themselves: refresh every 5 minutes while the app is open
    // (and every time you come back to it). Every minute was more load on Notion/Gmail than it gives.
    const t = setInterval(() => { if (document.visibilityState === "visible") loadToday(); }, 5 * 60_000);
    return () => { document.removeEventListener("visibilitychange", v); clearInterval(t); };
  }, [loadToday]);

  const todayCheck = checkins.find((c) => c.date === isoDay(now)) ?? null;
  const sore = (todayCheck?.sore ?? []) as Muscle[];
  const stats = useMemo(() => muscleStats(sets, now.getTime(), recovery(sets, now.getTime(), sore)), [sets, now, sore.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => buildItems(today, sets, gymLoading ? null : stats, now), [today, sets, stats, gymLoading, now]);
  const gymDaysWeek = new Set(sets.filter((s) => s.ts >= weekStart(now).getTime()).map((s) => sod(s.ts).getTime())).size;
  const clearToast = useCallback(() => setToast(null), []);
  const tomorrow = new Date(sod(now).getTime() + 86400000);

  async function lock() { await fetch("/api/login", { method: "DELETE" }); location.href = "/login"; }

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <div className="wm brand" aria-label="GVG">GVG</div>
          <div className="eyebrow">{WD[now.getDay()]} {fmt(now)} · Paramaribo</div>
          <h1>Fa waka, Galayn</h1>
        </div>
        <nav className="tabs" aria-label="Views">
          <a href="#home" aria-current={view === "home" ? "page" : undefined}>Today</a>
          <a href="#work" aria-current={view === "work" ? "page" : undefined}>Work</a>
          <a href="#gym" aria-current={view === "gym" ? "page" : undefined}>Gym</a>
        </nav>
      </header>
      <div className="planline">
        {WEEK.workDays[now.getDay()] && <span><b>Work</b> until {WEEK.workDays[now.getDay()]}</span>}
        {afterWork(now) && <span><b>{WEEK.workDays[now.getDay()] ? "After work" : "Today"}</b> {afterWork(now)}</span>}
        {afterWork(tomorrow) && <span><b>Tomorrow</b> {afterWork(tomorrow)}</span>}
      </div>
      {errors.length > 0 && (
        <div className="banner" role="alert">
          Some data didn&apos;t load: {errors.join(" · ")}. <button className="btn small" onClick={() => { setErrors([]); loadToday(); loadSets(); if (view === "work") loadWork(); }}>Try again</button>
        </div>
      )}

      {view === "home" ? (
        <TodayView items={items} loading={loading} onGym={() => (location.hash = "gym")} reload={loadToday} toast={setToast} gymDaysWeek={gymDaysWeek} onSkin={goSkin} />
      ) : view === "work" ? (
        <WorkView data={work} loading={workLoading} toast={setToast} onSkin={goSkin} />
      ) : (
        <GymView sets={sets} setSets={setSets} stats={stats} loading={gymLoading} toast={setToast} checkins={checkins} setCheckins={setCheckins} todayCheck={todayCheck} />
      )}

      <footer>
        <span>{today ? `Live from ${today.google ? "Todoist, Notion, Gmail and Sheets" : "Todoist and Notion"} · updated ${new Date(today.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Connecting to Todoist and Notion…"}</span>
        <span style={{ display: "flex", gap: 12 }}>
          <button onClick={() => { const on = !soundOn; sound.set(on); setSoundOn(on); if (on) sound.tap(); }} aria-pressed={soundOn}>{soundOn ? "Sound on" : "Sound off"}</button>
          {today && today.google === false && <a href="/api/google/connect">Connect Google</a>}
          {today && today.google && (today.googleAccounts ?? 1) < 2 && <a href="/api/google/connect">Add second Google account</a>}
          <button onClick={() => { loadToday(); loadSets(); if (view === "work") loadWork(); }}>Refresh</button>
          <button onClick={lock}>Lock</button>
        </span>
      </footer>
      <p className="credit">3D model: <a href="https://www.z-anatomy.com" target="_blank" rel="noreferrer">Z-Anatomy</a> (CC BY-SA 4.0), based on BodyParts3D by DBCLS (CC BY-SA 2.1 JP)</p>
      <Toast msg={toast} clear={clearToast} />
    </div>
  );
}
