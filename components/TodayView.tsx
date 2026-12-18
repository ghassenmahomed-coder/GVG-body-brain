"use client";
import { useState } from "react";
import { AREAS, AREA_ORDER, WEEK, type AreaId } from "@/lib/config";
import { areaSeverity, type Item, type TaskDTO, type ExpiryDTO, type TodoDTO, type PersonDTO } from "@/lib/today";
import { AddSheet, Pick, PersonFields } from "./AddSheet";
import { HomeBody3D } from "./Body3D";
import { sound } from "@/lib/sound";
import { DueField, Sheet, SkinPager, api, json, useSwipe, type Skin, type ToastMsg } from "./ui";
import { PhotoButton } from "./Camera";
import NewsRadar from "./NewsRadar";

type Props = { items: Item[]; loading: boolean; onGym: () => void; reload: () => Promise<void>; toast: (t: ToastMsg) => void; gymDaysWeek: number; onSkin: (s: Skin) => void };

function Row({ it, onOpen }: { it: Item; onOpen: (it: Item) => void }) {
  return (
    <button className={"row" + (it.sev === 2 ? " sev-hot" : it.sev === 1 ? " sev-warn" : "")} onClick={() => onOpen(it)}>
      <span className="bar" />
      <div>
        <div className="t">{it.title}</div>
        <div className="d"><span className="tag">{AREAS[it.area].name}</span>{it.detail}</div>
      </div>
      <span className="when">{it.when}</span>
    </button>
  );
}

const NEEDS_MAX = 5;
const PER_GROUP = 3;
const bySev = (a: Item, b: Item) => b.sev - a.sev || (a.sortDate ?? Infinity) - (b.sortDate ?? Infinity);

/* One body part's list. Kept calm: Hands shows the next 3 per project, automated mail is folded away. */
function AreaList({ area, items, onOpen }: { area: AreaId; items: Item[]; onOpen: (it: Item) => void }) {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [showQuiet, setShowQuiet] = useState(false);
  const list = items.filter((i) => i.area === area).sort(bySev);
  const main = list.filter((i) => !i.quiet), quiet = list.filter((i) => i.quiet);
  const toggle = (g: string) => setOpenGroups((x) => { const n = new Set(x); if (n.has(g)) n.delete(g); else n.add(g); return n; });
  let body: React.ReactNode;
  if (area === "hands") {
    const groups = new Map<string, Item[]>();
    main.forEach((i) => { const g = i.group || "Overig"; groups.set(g, [...(groups.get(g) || []), i]); });
    body = [...groups.entries()].map(([g, rows]) => {
      const shown = openGroups.has(g) ? rows : rows.slice(0, PER_GROUP);
      return (
        <div key={g} className="group">
          <div className="group-h">{g}<span className="note">{rows.length}</span></div>
          {shown.map((it) => <Row key={it.key} it={it} onOpen={onOpen} />)}
          {rows.length > PER_GROUP && <button className="more" onClick={() => toggle(g)}>{openGroups.has(g) ? "Minder tonen" : `+${rows.length - PER_GROUP} meer`}</button>}
        </div>
      );
    });
  } else body = main.map((it) => <Row key={it.key} it={it} onOpen={onOpen} />);
  return (
    <div className="list">
      {body}
      {quiet.length > 0 && <button className="more" onClick={() => setShowQuiet(!showQuiet)}>{showQuiet ? "Overige mail verbergen" : `Overige mail (${quiet.length})`}</button>}
      {showQuiet && quiet.map((it) => <Row key={it.key} it={it} onOpen={onOpen} />)}
      {!list.length && <div className="empty">Nothing here yet. Add a task with the {AREAS[area].name.toLowerCase()} label.</div>}
    </div>
  );
}

export default function TodayView({ items, loading, onGym, reload, toast, gymDaysWeek, onSkin }: Props) {
  const swipe = useSwipe(() => onSkin("work"));
  const [area, setArea] = useState<AreaId | null>(null);
  const [open, setOpen] = useState<Item | null>(null);
  const [adding, setAdding] = useState<AreaId | null>(null);
  const [radar, setRadar] = useState(false);
  const [allNeeds, setAllNeeds] = useState(false);
  const sev = areaSeverity(items);
  const sheetUrl = items.find((i) => i.kind === "money" && i.url)?.url;

  const needs = items.filter((i) => i.sev > 0).sort(bySev);
  const now = Date.now();
  const upcoming = items.filter((i) => (i.kind === "task" || i.kind === "todo") && i.sev === 0 && i.sortDate && i.sortDate - now < 8 * 86400000).sort((a, b) => a.sortDate! - b.sortDate!);
  const openItem = (it: Item) => (it.kind === "gym" ? onGym() : setOpen(it));
  const pick = (a: AreaId) => (a === "muscles" ? onGym() : a === "eyes" ? setRadar(true) : setArea(a));

  return (
    <section className="grid">
      <div className="figure" {...swipe}>
        <HomeBody3D sev={sev} onPick={pick} />
        <SkinPager current="body" onGo={onSkin} />
        <div className="chips">
          {AREA_ORDER.map((a) => {
            const n = items.filter((i) => i.area === a && i.sev > 0).length;
            return (
              <button key={a} className={"chip" + (sev[a] === 2 ? " st-hot" : sev[a] === 1 ? " st-warn" : "")} onClick={() => pick(a)} aria-label={`${AREAS[a].name}${n ? `, ${n} need attention` : ", all calm"}`}>
                <span className="dot" /><span className="n">{AREAS[a].name}</span><small>{n || ""}</small>
              </button>
            );
          })}
        </div>
      </div>
      <div className="panel">
        <div className="stats">
          <div className="stat"><div className="v">{items.filter((i) => i.sev === 2).length}</div><div className="k">overdue or lapsed</div></div>
          <div className="stat"><div className="v">{items.filter((i) => i.area === "heart" && i.sev > 0 && !i.theirMove).length}</div><div className="k">people waiting on you</div></div>
          <div className="stat"><div className="v">{gymDaysWeek}/{WEEK.gymDays.length}</div><div className="k">gym days this week</div></div>
        </div>
        <div className="sec">
          <div className="sec-h"><h2>Needs you</h2><span className="note">{loading ? "Loading…" : `${needs.length} item${needs.length === 1 ? "" : "s"}`}</span></div>
          <div className="list">
            {(allNeeds ? needs : needs.slice(0, NEEDS_MAX)).map((it) => <Row key={it.key} it={it} onOpen={openItem} />)}
            {needs.length > NEEDS_MAX && <button className="more" onClick={() => setAllNeeds(!allNeeds)}>{allNeeds ? "Alleen de top 5" : `Toon alle ${needs.length}`}</button>}
            {!loading && !needs.length && <div className="empty">Nothing glowing. Every area is calm.</div>}
          </div>
        </div>
        <div className="sec">
          <div className="sec-h"><h2>Coming up</h2><span className="note">Next 7 days</span></div>
          <div className="list">
            {upcoming.map((it) => <Row key={it.key} it={it} onOpen={openItem} />)}
            {!loading && !upcoming.length && <div className="empty">Nothing else dated this week.</div>}
          </div>
        </div>
      </div>

      <button className="fab" aria-label="Add a task" onClick={() => setAdding("brain")}>+</button>

      {area && (
        <Sheet title={AREAS[area].name} eyebrow={AREAS[area].sub} onClose={() => setArea(null)}>
          <AreaList area={area} items={items} onOpen={(x) => { setArea(null); openItem(x); }} />
          <div className="actions" style={{ marginTop: 14 }}>
            <button className="btn primary" onClick={() => { setAdding(area); setArea(null); }}>Add to {AREAS[area].name}</button>
            {area === "belly" && sheetUrl && <a className="btn" href={sheetUrl} target="_blank" rel="noopener noreferrer">Open money sheet</a>}
            <a className="btn" href={AREAS[area].link} target="_blank" rel="noopener noreferrer">Open {AREAS[area].linkName} in Notion</a>
          </div>
        </Sheet>
      )}
      {open?.task && <TaskSheet task={open.task} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {open?.expiry && <ExpirySheet doc={open.expiry} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {open?.person && <PersonSheet person={open.person} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {open?.todo && <TodoSheet todo={open.todo} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {(open?.kind === "page" || open?.kind === "mail" || open?.kind === "money") && (
        <Sheet title={open.title} eyebrow={AREAS[open.area].name} onClose={() => setOpen(null)}>
          <p className="note">{open.detail}</p>
          {open.url && <a className="btn primary" href={open.url} target="_blank" rel="noopener noreferrer">Open in {open.source === "Gmail" ? "Gmail" : open.source === "Sheets" ? "the sheet" : "Notion"}</a>}
        </Sheet>
      )}
      {radar && <NewsRadar onClose={() => setRadar(false)} onWatchlist={() => { setRadar(false); setArea("eyes"); }} toast={toast} reload={reload} />}
      {adding && <AddSheet initial={adding} onGym={onGym} onClose={() => setAdding(null)} reload={reload} toast={toast} />}
    </section>
  );
}

function TodoSheet({ todo, onClose, reload, toast }: { todo: TodoDTO; onClose: () => void; reload: () => Promise<void>; toast: (t: ToastMsg) => void }) {
  const [busy, setBusy] = useState(false);
  async function done() {
    setBusy(true);
    try {
      await api(`/api/todos/${todo.id}`, json("POST", {}));
      sound.done(); toast({ text: "Ticked off in Notion" }); onClose(); await reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); setBusy(false); }
  }
  return (
    <Sheet title={todo.text.length > 120 ? todo.text.slice(0, 117) + "…" : todo.text} eyebrow={`Notion · ${todo.page}`} onClose={onClose}>
      {todo.next
        ? <p className="note">This is the Next step on your Notion page "{todo.page}". When it's done, write the new next step there (or clear it) and it updates here.</p>
        : <p className="note">This is an open to-do on your Notion page "{todo.page}". Tick it here or open the page.</p>}
      {todo.next && todo.text.length > 120 && <p>{todo.text}</p>}
      <div className="actions">
        {!todo.next && <button className="btn primary" disabled={busy} onClick={done}>{busy ? "Ticking…" : "Done"}</button>}
        <a className="btn" href={todo.url} target="_blank" rel="noopener noreferrer">Open in Notion</a>
      </div>
    </Sheet>
  );
}

function AreaPick({ value, onChange }: { value: AreaId; onChange: (a: AreaId) => void }) {
  return (
    <div className="areapick" role="group" aria-label="Body part">
      {AREA_ORDER.map((a) => <button type="button" key={a} aria-pressed={value === a} onClick={() => onChange(a)}>{AREAS[a].name}</button>)}
    </div>
  );
}

function TaskSheet({ task, onClose, reload, toast }: { task: TaskDTO; onClose: () => void; reload: () => Promise<void>; toast: (t: ToastMsg) => void }) {
  const [content, setContent] = useState(task.content);
  const [due, setDue] = useState(task.due?.string || "");
  const [area, setArea] = useState<AreaId>(task.area);
  const [desc, setDesc] = useState(task.description);
  const [busy, setBusy] = useState<"" | "save" | "done" | "photo">("");
  const changed = content !== task.content || due !== (task.due?.string || "") || area !== task.area || desc !== task.description;

  async function save() {
    setBusy("save");
    try {
      await api(`/api/tasks/${task.id}`, json("PATCH", { content, description: desc, due: due !== (task.due?.string || "") ? due : undefined, area: area !== task.area ? area : undefined, labels: task.labels }));
      toast({ text: "Saved to Todoist" }); onClose(); reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); setBusy(""); }
  }
  async function done() {
    setBusy("done");
    try {
      await api(`/api/tasks/${task.id}`, json("POST", { action: "close" }));
      sound.done();
      toast({ text: task.due?.recurring ? "Done. Moved to its next date" : "Done in Todoist" }); onClose(); reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); setBusy(""); }
  }
  async function photo(b: Blob) {
    setBusy("photo");
    try {
      const fd = new FormData(); fd.append("file", b, "photo.jpg"); fd.append("note", "Photo from Body Map");
      await api(`/api/tasks/${task.id}/photo`, { method: "POST", body: fd });
      toast({ text: "Photo added to the task" });
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); }
    setBusy("");
  }
  return (
    <Sheet title={task.content} eyebrow={`Todoist${task.project ? " · " + task.project : ""}${task.due?.recurring ? " · repeats" : ""}`} onClose={onClose}>
      <div className="form">
        <button className="btn ok big" onClick={done} disabled={!!busy}>{busy === "done" ? "Completing…" : "✓ Done"}</button>
        <div className="field"><label htmlFor="et">Task</label><input id="et" value={content} onChange={(e) => setContent(e.target.value)} /></div>
        <DueField id="ed" label="Wanneer (leeg = geen datum)" value={due} onChange={setDue} />
        <div className="field"><label>Body part</label><AreaPick value={area} onChange={setArea} /></div>
        <div className="field"><label htmlFor="en">Notes</label><textarea id="en" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <div className="actions">
          <button className="btn primary" onClick={save} disabled={!changed || !!busy}>{busy === "save" ? "Saving…" : "Save changes"}</button>
          <PhotoButton onPhoto={photo} busy={busy === "photo"} />
          <a className="btn" href={task.url} target="_blank" rel="noopener noreferrer">Open in Todoist</a>
        </div>
      </div>
    </Sheet>
  );
}

const DOC_STATUS = ["Te doen", "Bezig", "Wacht op", "Klaar"] as const;

function ExpirySheet({ doc, onClose, reload, toast }: { doc: ExpiryDTO; onClose: () => void; reload: () => Promise<void>; toast: (t: ToastMsg) => void }) {
  const [date, setDate] = useState(doc.expires || "");
  const [notes, setNotes] = useState(doc.notes);
  const [status, setStatus] = useState<(typeof DOC_STATUS)[number] | "">((doc.status as (typeof DOC_STATUS)[number]) || "");
  const [waitingOn, setWaitingOn] = useState(doc.waitingOn || "");
  const [busy, setBusy] = useState<"" | "save" | "photo">("");
  async function save() {
    setBusy("save");
    try {
      await api(`/api/expiry/${doc.id}`, json("PATCH", { expires: date || null, notes, status, waitingOn }));
      toast({ text: "Updated in Notion" }); onClose(); reload();
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); setBusy(""); }
  }
  async function photo(b: Blob) {
    setBusy("photo");
    try {
      const fd = new FormData(); fd.append("file", b, "scan.jpg"); fd.append("note", doc.document);
      await api(`/api/expiry/${doc.id}/photo`, { method: "POST", body: fd });
      toast({ text: "Photo added to the Notion page" });
    } catch (e) { toast({ text: (e as Error).message, kind: "bad" }); }
    setBusy("");
  }
  return (
    <Sheet title={doc.document} eyebrow={["Expiry Dates", doc.type, doc.person || doc.car].filter(Boolean).join(" · ")} onClose={onClose}>
      <div className="form">
        <p className="note" style={{ margin: 0 }}>Renewed it? Set the new expiry date. Waiting on it? Set the status to Wacht op and Feet calms down.</p>
        <div className="field"><label>Status</label><Pick label="Status" options={DOC_STATUS} value={status} onChange={setStatus} /></div>
        {status === "Wacht op" && <div className="field"><label htmlFor="xw">Waar wacht je op</label><input id="xw" value={waitingOn} onChange={(e) => setWaitingOn(e.target.value)} placeholder="Nieuw rijbewijs van CBB" /></div>}
        <div className="field"><label htmlFor="xd">Expires</label><input id="xd" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="xn">Notes</label><textarea id="xn" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <div className="actions">
          <button className="btn primary" onClick={save} disabled={!!busy}>{busy === "save" ? "Saving…" : "Save to Notion"}</button>
          <PhotoButton onPhoto={photo} busy={busy === "photo"} label="Add photo of the document" />
          <a className="btn" href={doc.url} target="_blank" rel="noopener noreferrer">Open in Notion</a>
        </div>
      </div>
    </Sheet>
  );
}

/* Heart: someone from Notion People. Call, mail, or change their status and follow-up date. */
function PersonSheet({ person, onClose, reload, toast }: { person: PersonDTO; onClose: () => void; reload: () => Promise<void>; toast: (t: ToastMsg) => void }) {
  const [p, setP] = useState<Partial<PersonDTO>>(person);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api(`/api/people/${person.id}`, json("PATCH", p)); toast({ text: "Updated in Notion" }); onClose(); reload(); }
    catch (e) { toast({ text: (e as Error).message, kind: "bad" }); setBusy(false); }
  }
  return (
    <Sheet title={person.name} eyebrow={["People", person.role].filter(Boolean).join(" · ")} onClose={onClose}>
      <div className="actions" style={{ marginBottom: 14 }}>
        {person.phone && <a className="btn" href={`tel:${person.phone.replace(/[^+\d]/g, "")}`}>Bellen</a>}
        {person.phone && <a className="btn" href={`https://wa.me/${person.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        {person.email && <a className="btn" href={`mailto:${person.email}`}>Mailen</a>}
      </div>
      <div className="form">
        <PersonFields p={p} set={(x) => setP({ ...p, ...x })} />
        <div className="actions">
          <button className="btn primary" onClick={save} disabled={busy || !p.name?.trim()}>{busy ? "Saving…" : "Save to Notion"}</button>
          <a className="btn" href={person.url} target="_blank" rel="noopener noreferrer">Open in Notion</a>
        </div>
      </div>
    </Sheet>
  );
}
