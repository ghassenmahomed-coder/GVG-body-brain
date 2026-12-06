// Turns raw Todoist + Notion data into the items each body part shows, with a severity:
// 2 = red (overdue, lapsed), 1 = amber (close, waiting, quiet), 0 = calm.
import { AREA_ORDER, WEEK, type AreaId } from "./config";
import { dayDiff, fmt, parseDue, relDue, sod } from "./dates";
import { MUSCLES, MUSCLE_KEYS, type GymSet, type MuscleStat, type Muscle } from "./gym";

export type TaskDTO = { id: string; content: string; description: string; due: null | { date: string; recurring: boolean; string: string }; labels: string[]; area: AreaId; project: string; addedAt: string | null; url: string };
export type ExpiryDTO = { id: string; url: string; document: string; expires: string | null; type: string; person: string; car: string; notes: string; status?: string; waitingOn?: string; edited?: string };
export type PersonDTO = { id: string; url: string; name: string; kind: string; role: string; links: string[]; phone: string; email: string; status: string; followUp: string | null; notes: string };
export type PageDTO = { id: string; name: string; area: AreaId; quietDays: number; lastEdited: string | null; url: string | null };
export type TodoDTO = { id: string; text: string; due: string | null; pageId: string; page: string; area: AreaId; url: string; next?: boolean };
export type MailDTO = { id: string; who: string; subject: string; at: string; waiting: "you" | "them"; url: string; account?: string; auto?: boolean; unread?: boolean };
export type MoneyDTO = { id: string; title: string; detail: string; due: string | null; kind: "month" | "loan"; url: string };
export type TodayDTO = { tasks: TaskDTO[]; expiry: ExpiryDTO[]; pages: PageDTO[]; todos?: TodoDTO[]; todosPartial?: boolean; people?: PersonDTO[]; mail?: MailDTO[]; money?: MoneyDTO[]; google?: boolean; googleAccounts?: number; errors: string[]; fetchedAt: string };

export type Item = {
  key: string; area: AreaId; title: string; detail: string; sev: 0 | 1 | 2; when: string; sortDate?: number; source: string;
  kind: "task" | "expiry" | "page" | "gym" | "todo" | "mail" | "money" | "person";
  theirMove?: boolean; quiet?: boolean; group?: string; task?: TaskDTO; expiry?: ExpiryDTO; todo?: TodoDTO; person?: PersonDTO; url?: string;
};

export function buildItems(data: TodayDTO | null, sets: GymSet[], stats: Record<Muscle, MuscleStat> | null, now = new Date()): Item[] {
  const items: Item[] = [];
  data?.tasks.forEach((t) => {
    let sev: 0 | 1 | 2 = 0, when = "", sortDate: number | undefined;
    if (t.due) {
      const d = parseDue(t.due.date); const n = dayDiff(d, now);
      sev = n < 0 ? 2 : n <= 1 ? 1 : 0; when = relDue(d, now); sortDate = d.getTime();
      if (t.due.date.includes("T") && n === 0) when = "today " + d.toTimeString().slice(0, 5);
    } else if (t.area === "heart" && t.addedAt) {
      const n = -dayDiff(new Date(t.addedAt), now);
      sev = n >= 14 ? 2 : n >= 3 ? 1 : 0; when = n === 0 ? "new" : `${n}d waiting`;
    }
    items.push({ key: "t" + t.id, area: t.area, title: t.content, detail: t.description.split("\n")[0].slice(0, 140) || t.project, sev, when, sortDate, source: "Todoist", kind: "task", task: t, url: t.url, group: t.project || "Todoist" });
  });
  // Open to-dos from any Notion page: they always count as "to do"; a date in the to-do makes it red when late.
  // Calm rule: an undated to-do is listed in its body part but does not glow. Only a "Next step" glows without a date
  // (a watch/read item on Eyes never does).
  data?.todos?.forEach((t) => {
    let sev: 0 | 1 | 2 = t.next && t.area !== "eyes" ? 1 : 0, when = t.next ? "next step" : "to do", sortDate: number | undefined;
    if (t.due) {
      const d = parseDue(t.due); const n = dayDiff(d, now);
      // Same as Todoist: red when late, amber today/tomorrow, calm (in Coming up) when further away.
      sev = n < 0 ? 2 : n <= 1 ? 1 : 0; when = relDue(d, now); sortDate = d.getTime();
    }
    items.push({ key: "n" + t.id, area: t.area, title: t.text.length > 120 ? t.text.slice(0, 117) + "…" : t.text, detail: t.next ? `${t.page} · next step` : t.page, sev, when, sortDate, source: "Notion", kind: "todo", todo: t, url: t.url, group: t.page });
  });
  // People you are busy with (calm) or owe a follow-up (amber, red when late).
  data?.people?.forEach((p) => {
    let sev: 0 | 1 | 2 = p.status === "Follow-up" ? 1 : 0, when = p.status === "Nu mee bezig" ? "bezig" : "follow-up", sortDate: number | undefined;
    if (p.followUp) {
      const d = parseDue(p.followUp); const n = dayDiff(d, now); sortDate = d.getTime();
      sev = n < 0 ? 2 : n <= 1 ? 1 : sev; when = "follow-up " + relDue(d, now);
    }
    items.push({ key: "p" + p.id, area: "heart", title: p.name, detail: [p.role, p.links.join(", ")].filter(Boolean).join(" · ") || p.notes.slice(0, 140), sev, when, sortDate, source: "Notion", kind: "person", person: p, url: p.url });
  });
  // Gmail: mail waiting on your reply (Heart), and mail you sent that got no answer yet.
  // With two accounts connected, say which inbox it is in.
  const accounts = new Set((data?.mail ?? []).map((m) => m.account).filter(Boolean));
  data?.mail?.forEach((m) => {
    const n = Math.max(0, -dayDiff(new Date(m.at), now));
    if (accounts.size > 1 && m.account) m = { ...m, subject: `${m.account.split("@")[0]} · ${m.subject}` };
    if (m.waiting === "you" && m.auto) {
      // Newsletters, alerts, receipts: listed under Heart for 7 days, never glowing.
      items.push({ key: "m" + m.id, area: "heart", title: `${m.unread ? "● " : ""}Mail from ${m.who}`, detail: m.subject, sev: 0, when: n === 0 ? "today" : `${n}d ago`, sortDate: new Date(m.at).getTime(), source: "Gmail", kind: "mail", url: m.url, quiet: true });
    } else if (m.waiting === "you") {
      const sev: 0 | 1 | 2 = n >= 7 ? 2 : n >= 2 ? 1 : 0;
      items.push({ key: "m" + m.id, area: "heart", title: `${m.unread ? "● " : ""}Reply to ${m.who}`, detail: m.subject, sev, when: n === 0 ? "today" : `${n}d waiting`, source: "Gmail", kind: "mail", url: m.url });
    } else if (n >= 4) {
      items.push({ key: "m" + m.id, area: "heart", title: `No answer yet from ${m.who}`, detail: m.subject, sev: 1, when: `${n}d ago`, source: "Gmail", kind: "mail", url: m.url, theirMove: true });
    }
  });
  // Money sheet: an unfilled month, or a loan repayment that is close or late.
  data?.money?.forEach((r) => {
    let sev: 0 | 1 | 2 = 0, when = r.kind === "loan" ? "no date" : "", sortDate: number | undefined;
    if (r.due) {
      const d = parseDue(r.due); const n = dayDiff(d, now); sortDate = d.getTime();
      sev = r.kind === "month" ? (n < -7 ? 2 : 1) : n < 0 ? 2 : n <= 3 ? 1 : 0;
      when = relDue(d, now);
    }
    items.push({ key: "$" + r.id, area: "belly", title: r.title, detail: r.detail, sev, when, sortDate, source: "Sheets", kind: "money", url: r.url || undefined });
  });
  data?.expiry.forEach((e) => {
    if (e.status === "Klaar") return;
    let sev: 0 | 1 | 2 = 0, when = "", sortDate: number | undefined;
    if (!e.expires) { sev = 1; when = "no date"; }
    else {
      const d = parseDue(e.expires); const n = dayDiff(d, now); sortDate = d.getTime();
      sev = n < 0 ? 2 : n <= 30 ? 1 : 0; when = n < 0 ? "lapsed " + fmt(d) : n <= 60 ? `in ${n}d` : fmt(d);
    }
    let detail = e.notes.slice(0, 140);
    // Waiting on someone else: still listed, but calm. Busy with it: never red.
    if (e.status === "Wacht op") {
      const since = e.edited ? Math.max(0, -dayDiff(new Date(e.edited), now)) : 0;
      sev = 0; when = since ? `waiting ${since}d` : "waiting";
      detail = e.waitingOn ? `Wacht op: ${e.waitingOn}` : detail;
    } else if (e.status === "Bezig") { sev = Math.min(sev, 1) as 0 | 1; when = "bezig · " + when; }
    else if (sev === 0) return; // calm documents stay in Notion, not on the body
    items.push({ key: "e" + e.id, area: "feet", title: e.document, detail, sev, when, sortDate, source: "Notion", kind: "expiry", expiry: e, url: e.url });
  });
  data?.pages.forEach((p) => {
    if (!p.lastEdited) return;
    const n = -dayDiff(new Date(p.lastEdited), now);
    if (n < p.quietDays) return;
    items.push({ key: "p" + p.id, area: p.area, title: `${p.name} untouched for ${Math.floor(n / 7)} weeks`, detail: "Open it and decide: next step, park it, or archive it", sev: 1, when: `${Math.floor(n / 7)}w quiet`, source: "Notion", kind: "page", url: p.url || undefined });
  });
  if (stats) {
    const ws = sod(now).getTime();
    if (WEEK.gymDays.includes(now.getDay()) && !sets.some((s) => s.ts >= ws))
      items.push({ key: "g-day", area: "muscles", title: "Gym day", detail: WEEK.workDays[now.getDay()] ? `After work (from ${WEEK.workDays[now.getDay()]}). Today's plan is ready in the Gym tab` : "Today's plan is ready in the Gym tab", sev: 1, when: WEEK.workDays[now.getDay()] && WEEK.workDays[now.getDay()] !== WEEK.workUntil ? `from ${WEEK.workDays[now.getDay()]}` : "today", source: "Weekschema", kind: "gym" });
    const faded = MUSCLE_KEYS.filter((m) => stats[m].faded);
    if (faded.length) items.push({ key: "g-fade", area: "muscles", title: "Fading: " + faded.map((m) => MUSCLES[m].toLowerCase()).join(", "), detail: "Not trained in 10+ days", sev: 1, when: "fading", source: "Workout log", kind: "gym" });
  }
  return items;
}

export function areaSeverity(items: Item[]) {
  const out = {} as Record<AreaId, 0 | 1 | 2>;
  AREA_ORDER.forEach((a) => (out[a] = 0));
  items.forEach((i) => { if (i.sev > out[i.area]) out[i.area] = i.sev; });
  return out;
}
