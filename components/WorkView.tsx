"use client";
// Halliburton work mode: the figure in a coverall, competencies as quests, trainings and shift logs as XP,
// and GranMorgu offshore as the boss fight. Read-only: everything comes from Work – Halliburton in Notion.
import { useEffect, useMemo, useState } from "react";
import { NOTION } from "@/lib/config";
import { DAY, MON, WD, dayDiff, parseDue, sod } from "@/lib/dates";
import { bossFight, DEFAULT_RULES, DEFAULT_SHIFT_MINUTES, type WorkTask, levelPlans, nextPlan, notesFor, playerLevel, rankName, shiftXp, short, trainingXp, xpLines, type Competency, type LearnBlock, type LearnCard, type LevelPlan, type TextPart, type WorkDTO } from "@/lib/work";
import { WorkBody3D } from "./Body3D";
import { Sheet, SkinPager, useSwipe, type Skin, type ToastMsg } from "./ui";
import { sound } from "@/lib/sound";

type Props = { data: WorkDTO | null; loading: boolean; toast: (t: ToastMsg) => void; onSkin: (s: Skin) => void };

const NOTION_URL = (id: string) => "https://www.notion.so/" + id.replace(/-/g, "");
const day = (iso: string | null) => { if (!iso) return ""; const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${MON[m - 1]}${y !== new Date().getFullYear() ? " " + y : ""}`; };
const LEVEL_KEY = "gvg-work-level";

function Pips({ c }: { c: Competency }) {
  return (
    <span className="pips" aria-label={`Level ${c.current} of ${c.max}, target level ${c.target}`}>
      {Array.from({ length: c.max }, (_, i) => i + 1).map((l) => (
        <i key={l} className={(l <= c.current ? "on" : "") + (l === c.target && l > c.current ? " target" : "")} />
      ))}
    </span>
  );
}

// One level of a competency: every item, ticked or open, so you can see what is left before you book the check-in.
function LevelBlock({ p, open: startOpen }: { p: LevelPlan; open: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const state = p.reached ? "Signed off" : p.ready ? "Ready for check-in" : p.done ? "In progress" : "Not started";
  const groups = [...new Set(p.items.map((i) => i.group))];
  return (
    <div className={"lvb" + (p.reached ? " reached" : p.ready ? " ready" : "")}>
      <button className="lvl-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>Level {p.level}</b>
        <span className="note">{p.done} of {p.total} done</span>
        <span className="lvl-state">{state}</span>
      </button>
      <div className="qbar"><i style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></div>
      {open && (
        <div className="lvl-items">
          {p.ready && !p.reached && <p className="lvl-tip">Everything for level {p.level} is done. You can book the check-in for this level.</p>}
          {groups.map((g) => (
            <div key={g}>
              {groups.length > 1 && <div className="lvl-g">{g}</div>}
              {p.items.filter((i) => i.group === g).map((i, k) => (
                <div key={k} className={"chkrow" + (i.checked ? " done" : "")}>
                  <span className="chk">{i.checked ? "✓" : ""}</span>
                  <span className="t">{i.text}{i.training && <span className="tag">{i.viaTraining ? "done in Trainings" : "training · " + i.training.status.toLowerCase()}</span>}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const lc = (t: string) => (/^(Today|Tomorrow)$/.test(t) ? t.toLowerCase() : t);
const dayLabel = (d: Date, now: Date) => { const n = dayDiff(d, now); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : `${WD[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON[d.getMonth()]}`; };
function shiftSpan(s: WorkTask) {
  const start = parseDue(s.due!);
  const end = new Date(start.getTime() + (s.minutes ?? DEFAULT_SHIFT_MINUTES) * 60000);
  return { start, end };
}

// Shifts and work to-dos from the Halliburton project in Todoist. Days off are the days between two shifts
// on which no shift starts, so they follow the shifts: change a shift in Todoist and the days off follow.
type Off = { from: Date; to: Date; days: number };
function daysOff(shifts: WorkTask[]): Off[] {
  const days = [...new Set(shifts.map((s) => sod(parseDue(s.due!)).getTime()))].sort((a, b) => a - b);
  const out: Off[] = [];
  for (let i = 1; i < days.length; i++) {
    const n = Math.round((days[i] - days[i - 1]) / DAY) - 1;
    if (n > 0) out.push({ from: new Date(days[i - 1] + DAY), to: new Date(days[i] - DAY), days: n });
  }
  return out;
}

function Shifts({ td, now }: { td: NonNullable<WorkDTO["todoist"]>; now: Date }) {
  const [all, setAll] = useState(false);
  const today = sod(now).getTime();
  const upcoming = td.shifts.map((s) => ({ s, ...shiftSpan(s) })).filter((x) => x.end > now);
  const offs = daysOff(td.shifts).filter((o) => o.to.getTime() >= today);
  const cur = upcoming.find((x) => x.start <= now);
  const offNow = !cur ? offs.find((o) => o.from.getTime() <= today && o.to.getTime() >= today) : undefined;
  const head = cur ?? upcoming[0];
  type Row = { at: number; shift?: (typeof upcoming)[number]; off?: Off };
  const rows: Row[] = [
    ...upcoming.filter((x) => x !== head).map((x) => ({ at: x.start.getTime(), shift: x })),
    ...offs.filter((o) => o !== offNow).map((o) => ({ at: o.from.getTime(), off: o })),
  ].sort((a, b) => a.at - b.at);
  const list = all ? rows : rows.slice(0, 6);
  const range = (o: Off) => o.days === 1 ? dayLabel(o.from, now) : `${dayLabel(o.from, now)} – ${dayLabel(o.to, now)}`;
  return (
    <div className="sec">
      <div className="sec-h"><h2>Shifts</h2><span className="note">From Todoist · Halliburton</span></div>
      {offNow ? (
        <div className="shift-now off">
          <div className="eyebrow">Day off</div>
          <div className="rank">Off {offNow.days === 1 ? "today" : `until ${lc(dayLabel(offNow.to, now))}`}</div>
          {head && <div className="note">Next: {head.s.title}, {lc(dayLabel(head.start, now))} {hm(head.start)}</div>}
        </div>
      ) : head ? (
        <div className={"shift-now" + (cur ? " on" : "")}>
          <div className="eyebrow">{cur ? "On shift now" : "Next shift"}</div>
          <div className="rank">{head.s.title}</div>
          <div className="note">{dayLabel(head.start, now)} · {hm(head.start)} → {hm(head.end)}{!cur && dayDiff(head.start, now) > 1 ? ` · in ${dayDiff(head.start, now)} days` : ""}</div>
        </div>
      ) : <div className="empty">No shifts planned. Add them in your Halliburton project in Todoist, with "shift" in the name and a start time.</div>}
      {offNow && head && (
        <div className="list">
          <a className="row" href={head.s.url} target="_blank" rel="noopener noreferrer"><span className="bar" /><div><div className="t">{head.s.title}</div><div className="d">{dayLabel(head.start, now)} · {hm(head.start)} → {hm(head.end)}</div></div></a>
        </div>
      )}
      {list.length > 0 && (
        <div className="list">
          {list.map((r) => r.shift ? (
            <a key={r.shift.s.id} className="row" href={r.shift.s.url} target="_blank" rel="noopener noreferrer">
              <span className="bar" />
              <div><div className="t">{r.shift.s.title}</div><div className="d">{dayLabel(r.shift.start, now)} · {hm(r.shift.start)} → {hm(r.shift.end)}</div></div>
            </a>
          ) : (
            <div key={"off" + r.at} className="row offrow">
              <span className="bar" />
              <div><div className="t">Off</div><div className="d">{range(r.off!)} · {r.off!.days} day{r.off!.days === 1 ? "" : "s"}</div></div>
            </div>
          ))}
          {rows.length > 6 && <button className="more" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${rows.length}`}</button>}
        </div>
      )}
      {td.tasks.length > 0 && (
        <>
          <div className="group-h" style={{ marginTop: 8 }}>Work to-dos<span className="note">{td.tasks.length}</span></div>
          <div className="list">
            {td.tasks.map((t) => {
              const d = t.due ? parseDue(t.due) : null;
              return (
                <a key={t.id} className="row" href={t.url} target="_blank" rel="noopener noreferrer">
                  <span className="bar" />
                  <div><div className="t">{t.title}</div><div className="d">{d ? `${dayLabel(d, now)}${t.timed ? " " + hm(d) : ""}` : "No date"}</div></div>
                </a>
              );
            })}
          </div>
        </>
      )}
      {td.error && <p className="note">Couldn't load Todoist just now.</p>}
      {td.projectUrl && <a className="more" href={td.projectUrl} target="_blank" rel="noopener noreferrer">Change shifts and to-dos in Todoist</a>}
    </div>
  );
}

function Text({ parts }: { parts: TextPart[] }) {
  return <>{parts.map((p, i) => {
    const t = p.bold ? <b>{p.text}</b> : p.text;
    return p.href && /^https?:\/\//.test(p.href) ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{t}</a> : <span key={i}>{t}</span>;
  })}</>;
}

// One section of a Learn card: paragraphs, and runs of list items grouped into one list.
function Blocks({ blocks }: { blocks: LearnBlock[] }) {
  const out: React.ReactNode[] = [];
  for (let i = 0; i < blocks.length; ) {
    const b = blocks[i];
    if (b.kind === "p") { out.push(<p key={i}><Text parts={b.parts} /></p>); i++; continue; }
    if (b.kind === "img") {
      out.push(
        <figure key={i} className="lfig">
          <a href={b.src} target="_blank" rel="noopener noreferrer"><img src={b.src} alt={b.parts.map((p) => p.text).join("") || "Photo"} loading="lazy" /></a>
          {b.parts.length > 0 && <figcaption><Text parts={b.parts} /></figcaption>}
        </figure>,
      );
      i++; continue;
    }
    const run: LearnBlock[] = [];
    while (i < blocks.length && blocks[i].kind === b.kind) run.push(blocks[i++]);
    const items = run.map((r, k) => <li key={k}><Text parts={r.parts} /></li>);
    out.push(b.kind === "num" ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>);
  }
  return <>{out}</>;
}

export default function WorkView({ data, loading, toast, onSkin }: Props) {
  const [open, setOpen] = useState<Competency | null>(null);
  const [card, setCard] = useState<LearnCard | null>(null);
  const rules = data?.rules ?? DEFAULT_RULES;
  const [allXp, setAllXp] = useState(false);
  const [allTr, setAllTr] = useState(false);
  const lines = useMemo(() => (data ? xpLines(data) : []), [data]);
  const xp = lines.reduce((s, l) => s + l.xp, 0);
  const lv = playerLevel(xp);
  const boss = data ? bossFight(data) : null;
  const swipe = useSwipe(
    () => (boss?.unlocked ? onSkin("offshore") : toast({ text: "Offshore gear unlocks when you beat your big boss" })),
    () => onSkin("body"),
  );

  // Level up: cheer once when the level is higher than the last time you opened Work.
  useEffect(() => {
    if (!data) return;
    try {
      const last = Number(localStorage.getItem(LEVEL_KEY) || 0);
      if (last && lv.level > last) { sound.record(); toast({ text: `Level up! You're now level ${lv.level}, ${rankName(lv.level, rules)}`, kind: "pb" }); }
      localStorage.setItem(LEVEL_KEY, String(lv.level));
    } catch {}
  }, [data, lv.level]); // eslint-disable-line react-hooks/exhaustive-deps

  const trainings = data?.trainings ?? [];
  const todo = trainings.filter((t) => t.status !== "Done").sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || trainingXp(b, rules) - trainingXp(a, rules));
  const done = trainings.filter((t) => t.status === "Done").sort((a, b) => (b.doneOn ?? "").localeCompare(a.doneOn ?? ""));
  const comps = data?.competencies ?? [];

  return (
    <section className="grid">
      <div className="figure work-fig" {...swipe}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: 8 }}>
          <span className="note">Operator Assistant II · Baroid</span>
        </div>
        <WorkBody3D level={lv.level} label={rankName(lv.level, rules)} />
        <SkinPager current="work" onGo={onSkin} offshoreUnlocked={!!boss?.unlocked} />
        <div className="player">
          <div className="player-h">
            <div><div className="eyebrow">Rank</div><div className="rank">{rankName(lv.level, rules)}</div></div>
            <div className="plv mono">Lv {lv.level}</div>
          </div>
          <div className="xpbar" role="progressbar" aria-valuemin={lv.from} aria-valuemax={lv.to} aria-valuenow={xp} aria-label="XP to next level"><i style={{ width: `${Math.max(3, lv.pct)}%` }} /></div>
          <div className="note">{data ? `${xp} XP · ${lv.to - xp} to level ${lv.level + 1}` : "Loading your XP…"}</div>
        </div>
      </div>

      <div className="panel">
        {data?.todoist && <Shifts td={data.todoist} now={new Date()} />}
        <div className="sec">
          <div className="sec-h"><h2>Competencies</h2><span className="note">Your quests · sign-offs raise the level</span></div>
          <div className="quests">
            {comps.map((c) => (
              <button key={c.id} className={"quest cq" + (c.current >= c.target && c.target > 0 ? " done" : "")} onClick={() => setOpen(c)}>
                <div className="qt">{short(c.title)}</div>
                <div className="cq-lv"><Pips c={c} /><span className="note mono">L{c.current}/{c.max}</span></div>
                {(() => {
                  const p = nextPlan(c, trainings);
                  if (!p) return (<>
                    <div className="qbar"><i style={{ width: `${c.progress}%` }} /></div>
                    <div className="note">{c.progress}% to L{Math.min(c.max, c.current + 1)}{c.nextStep ? ` · ${c.nextStep}` : ""}</div>
                  </>);
                  const left = p.items.filter((i) => !i.checked);
                  return (<>
                    <div className="qbar"><i style={{ width: `${Math.round((p.done / p.total) * 100)}%` }} /></div>
                    {p.ready
                      ? <div className="note ok-t">Level {p.level}: all {p.total} done. Ready to book the check-in.</div>
                      : <div className="note">Level {p.level}: {p.done} of {p.total} done. Still to do: {left.slice(0, 2).map((i) => i.text).join(" · ")}{left.length > 2 ? ` and ${left.length - 2} more` : ""}</div>}
                  </>);
                })()}
              </button>
            ))}
            {!loading && !comps.length && <div className="empty">No competencies yet. Add them in Work – Halliburton in Notion.</div>}
          </div>
        </div>

        <div className="sec">
          <div className="sec-h"><h2>Learn</h2><span className="note">Your gear and work, plus your own notes</span></div>
          <div className="learn">
            {(data?.learn ?? []).map((c) => {
              const n = data ? notesFor(c, data.log).length : 0;
              return (
                <button key={c.id} className="lcard" onClick={() => setCard(c)}>
                  <span className="lc-ic" aria-hidden>{c.icon || "📘"}</span>
                  <span className="lc-b">
                    <span className="qt">{c.title}</span>
                    {c.summary && <span className="note">{c.summary}</span>}
                    <span className="lc-m">{c.category && <span className="pill">{c.category}</span>}{n > 0 && <span className="pill on">{n} note{n === 1 ? "" : "s"} from your log</span>}</span>
                  </span>
                </button>
              );
            })}
            {!loading && !(data?.learn ?? []).length && <div className="empty">No cards yet. Add one in the Learn list on Work – Halliburton in Notion.</div>}
          </div>
          <a className="more" href={NOTION_URL(NOTION.workLearnPage)} target="_blank" rel="noopener noreferrer">Add or reorder cards in Notion</a>
        </div>

        {boss && boss.reqs.length > 0 && (
          <div className="sec">
            <div className="sec-h"><h2>Big boss</h2><span className="note">{boss.done} of {boss.reqs.length} steps done</span></div>
            <div className={"boss" + (boss.unlocked ? " won" : "")}>
              <div className="qt">{boss.name}</div>
              <div className="qbar"><i style={{ width: `${(boss.done / boss.reqs.length) * 100}%` }} /></div>
              {boss.reqs.map((r) => (
                <div key={r.label} className={"req" + (r.done ? " done" : "")}>
                  <span className="chk" aria-hidden>{r.done ? "✓" : ""}</span>
                  <div><div className="t">{r.label}</div><div className="note">{r.detail}</div></div>
                </div>
              ))}
              <p className="note" style={{ margin: 0 }}>{boss.unlocked ? "Beaten: your offshore gear skin is ready." : "Clear every step to unlock the offshore gear skin."} <a href={NOTION_URL(NOTION.workRulesPage)} target="_blank" rel="noopener noreferrer">Change the boss or its steps</a></p>
            </div>
          </div>
        )}

        <div className="sec">
          <div className="sec-h"><h2>Trainings</h2><span className="note">Next up · each one is XP</span></div>
          <div className="list">
            {todo.length > 0 && <div className="group-h">To do<span className="note">{todo.length}</span></div>}
            {(allTr ? todo : todo.slice(0, 3)).map((t) => (
              <a key={t.id} className="row" href={NOTION_URL(t.id)} target="_blank" rel="noopener noreferrer">
                <span className="bar" />
                <div><div className="t">{t.title}</div><div className="d">{t.status === "In progress" ? "In progress" : t.due ? `Due ${day(t.due)}` : "No date yet"}</div></div>
                <span className="when xp">+{trainingXp(t, rules)} XP</span>
              </a>
            ))}
            {allTr && done.length > 0 && <div className="group-h">Done<span className="note">{done.length}</span></div>}
            {allTr && done.map((t) => (
              <a key={t.id} className="row done" href={NOTION_URL(t.id)} target="_blank" rel="noopener noreferrer">
                <span className="bar" />
                <div><div className="t">{t.title}</div><div className="d">Done {day(t.doneOn)}{t.expires ? ` · expires ${day(t.expires)}` : ""}</div></div>
                <span className="when xp got">+{trainingXp(t, rules)}</span>
              </a>
            ))}
            {trainings.length > 3 && <button className="more" onClick={() => setAllTr(!allTr)}>{allTr ? "Show less" : `Show all ${trainings.length} (${done.length} done)`}</button>}
            {!loading && !trainings.length && <div className="empty">No trainings yet.</div>}
          </div>
        </div>

        {(data?.certs?.length ?? 0) > 0 && (
          <div className="sec">
            <div className="sec-h"><h2>Certificates</h2><span className="note">From Expiry Dates</span></div>
            <div className="list">
              {data!.certs!.map((c) => {
                const n = c.expires ? dayDiff(parseDue(c.expires), new Date()) : null;
                return (
                  <a key={c.id} className={"row" + (n !== null && n < 0 ? " late" : "")} href={c.url} target="_blank" rel="noopener noreferrer">
                    <span className="bar" />
                    <div><div className="t">{c.document}</div><div className="d">{c.expires ? (n! < 0 ? `Expired ${day(c.expires)}` : `Expires ${day(c.expires)}`) : "No expiry date set"}</div></div>
                  </a>
                );
              })}
            </div>
          </div>
        )}

        <div className="sec">
          <a className="btn primary logshift" href={NOTION_URL(NOTION.workLogPage)} target="_blank" rel="noopener noreferrer">Log a shift</a>
          <div className="sec-h"><h2>XP log</h2><span className="note">{data?.log.length ? `${data.log.length} shifts logged` : `Log a shift in Werklog: +${shiftXp(rules)} XP`}</span></div>
          <div className="list">
            {(allXp ? lines : lines.slice(0, 5)).map((l, i) => (
              <div key={i} className="row"><span className="bar" /><div><div className="t">{l.label}</div><div className="d">{day(l.date)}</div></div><span className="when xp got">+{l.xp}</span></div>
            ))}
            {lines.length > 5 && <button className="more" onClick={() => setAllXp(!allXp)}>{allXp ? "Show less" : `Show all ${lines.length}`}</button>}
            {!loading && !lines.length && <div className="empty">No XP yet. Finish a training to earn your first.</div>}
          </div>
        </div>

        <div className="actions">
          <a className="btn" href={NOTION_URL(NOTION.workPage)} target="_blank" rel="noopener noreferrer">Open Work – Halliburton in Notion</a>
          <a className="btn" href={NOTION_URL(NOTION.workRulesPage)} target="_blank" rel="noopener noreferrer">Change XP and rank names</a>
        </div>
        <p className="note" style={{ margin: 0 }}>The app only reads. Change levels, trainings, shift logs, Learn cards and game rules in Notion, and Work follows.</p>
      </div>

      {open && (
        <Sheet title={short(open.title)} eyebrow={`Level ${open.current} of ${open.max} · target L${open.target}`} onClose={() => setOpen(null)}>
          <div className="form">
            <div className="cq-lv"><Pips c={open} /><span className="note">Signed off up to level {open.current}</span></div>
            {open.nextStep && <p style={{ margin: 0 }}><b>Next step:</b> {open.nextStep}</p>}
            {levelPlans(open, trainings).length > 0 && (
              <div className="lvls">
                <div className="note">What each level needs before you book its check-in. Tick items off in this competency's Notion page and the app follows.</div>
                {levelPlans(open, trainings).map((p) => <LevelBlock key={p.level} p={p} open={p.level === (nextPlan(open, trainings)?.level ?? -1)} />)}
              </div>
            )}
            {open.lastAssessed && <p className="note" style={{ margin: 0 }}>Last checked {day(open.lastAssessed)}. Level {open.current + 1} is worth 500 XP.</p>}
            <a className="btn primary" href={NOTION_URL(open.id)} target="_blank" rel="noopener noreferrer">Open in Notion</a>
          </div>
        </Sheet>
      )}
      {card && (() => {
        const notes = data ? notesFor(card, data.log) : [];
        return (
          <Sheet title={card.title} eyebrow={card.category || "Learn"} onClose={() => setCard(null)}>
            <div className="form learn-body">
              {card.summary && <p className="lead">{card.summary}</p>}
              {card.sections.map((sec, i) => {
                const q = /question|vragen/i.test(sec.title);
                return (
                  <div key={i} className={"lsec" + (q ? " myq" : "")}>
                    {sec.title && <h3>{sec.title}</h3>}
                    <Blocks blocks={sec.blocks} />
                    {q && !sec.blocks.length && <p className="note">No questions yet. Write one under this heading in Notion, then ask me in the chat to answer it. The answer goes on this card.</p>}
                    {q && <a className="more" href={NOTION_URL(card.id)} target="_blank" rel="noopener noreferrer">Add a question</a>}
                  </div>
                );
              })}
              <div className="lsec">
                <h3>From your work log</h3>
                {notes.length ? (
                  <div className="list">
                    {notes.map((e) => (
                      <a key={e.id} className="row" href={NOTION_URL(e.id)} target="_blank" rel="noopener noreferrer">
                        <span className="bar" />
                        <div>
                          <div className="t">{e.title}</div>
                          <div className="d">{[day(e.date), e.location, e.equipment].filter(Boolean).join(" · ")}</div>
                          {e.learned && <div className="d">{e.learned}</div>}
                        </div>
                      </a>
                    ))}
                  </div>
                ) : <p className="note">Nothing yet. Log a shift in Werklog that mentions {card.keywords[0] || "this"} and it shows up here.</p>}
              </div>
              <a className="btn primary" href={NOTION_URL(card.id)} target="_blank" rel="noopener noreferrer">Edit this card in Notion</a>
              <p className="note" style={{ margin: 0 }}>Each heading in the Notion page is a section here. Change Keywords to choose which work log notes show.</p>
            </div>
          </Sheet>
        );
      })()}
    </section>
  );
}
