// Halliburton work mode: the job as a game. Competencies are quests, trainings and shift logs are XP,
// going offshore on GranMorgu is the boss fight. Pure functions, used on the server and in the browser.

export type Training = { id: string; url: string; title: string; status: "To do" | "In progress" | "Done"; doneOn: string | null; due: string | null; expires: string | null; competencies: string[] };
export type CheckItem = { text: string; checked: boolean };
export type CheckGroup = { level: number; title: string; items: CheckItem[] };
export type Competency = { id: string; url: string; title: string; current: number; target: number; max: number; progress: number; nextStep: string; category: string; lastAssessed: string | null; checklist: CheckGroup[] };
export type LogEntry = { id: string; url: string; title: string; date: string | null; signOff: boolean; competencies: string[]; equipment: string; learned: string; location: string };

// Learn cards: one Notion page per piece of equipment or work area. Each heading in the page is a section.
export type TextPart = { text: string; href?: string; bold?: boolean };
export type LearnBlock = { kind: "p" | "li" | "num"; parts: TextPart[] };
export type LearnSection = { title: string; blocks: LearnBlock[] };
export type LearnCard = { id: string; url: string; title: string; icon: string; category: string; order: number; summary: string; keywords: string[]; sections: LearnSection[] };

// Game rules, kept in Notion so the numbers and rank names can be changed there. These defaults are used
// only when that list is empty or can't be read.
export type XpRule = { name: string; xp: number; match: string[] };
export type Rules = { xp: XpRule[]; ranks: { name: string; level: number }[] };
export const DEFAULT_RULES: Rules = {
  xp: [
    { name: "Offshore course", xp: 250, match: ["bosiet", "huet", "offshore"] },
    { name: "Exam", xp: 200, match: ["exam"] },
    { name: "Training", xp: 100, match: [] },
    { name: "Competency level", xp: 500, match: [] },
    { name: "Shift log", xp: 25, match: [] },
    { name: "Sign-off asked", xp: 25, match: [] },
  ],
  ranks: ["Greenhand", "Floorhand", "Shaker hand", "Solids hand", "Senior hand", "Lead hand", "Offshore ready"].map((name, i) => ({ name, level: i + 1 })),
};
const ruleXp = (r: Rules, word: RegExp, fallback: number) => r.xp.find((x) => word.test(x.name))?.xp ?? fallback;
export const competencyXp = (r: Rules) => ruleXp(r, /competenc/i, 500);
export const shiftXp = (r: Rules) => ruleXp(r, /shift|werklog/i, 25);
export const signOffXp = (r: Rules) => ruleXp(r, /sign.?off/i, 25);

export type WorkDTO = { competencies: Competency[]; trainings: Training[]; log: LogEntry[]; learn: LearnCard[]; rules: Rules; fetchedAt: string };

// "L3" -> 3, "0" or "To fill in" -> 0.
export const levelNum = (s: string) => { const m = /^L?(\d)$/.exec(s.trim()); return m ? Number(m[1]) : 0; };

// XP per training: the first XP rule whose match words are in the training's name, highest XP first;
// otherwise the plain training rule.
export function trainingXp(t: Pick<Training, "title">, r: Rules = DEFAULT_RULES) {
  const name = t.title.toLowerCase();
  const hit = r.xp.filter((x) => x.match.length && x.match.some((w) => w && name.includes(w))).sort((a, b) => b.xp - a.xp)[0];
  if (hit) return hit.xp;
  return r.xp.find((x) => /^training/i.test(x.name) && !x.match.length)?.xp ?? 100;
}

export type XpLine = { label: string; xp: number; date: string | null };

export function xpLines(d: WorkDTO): XpLine[] {
  const out: XpLine[] = [];
  const r = d.rules ?? DEFAULT_RULES;
  d.trainings.filter((t) => t.status === "Done").forEach((t) => out.push({ label: t.title, xp: trainingXp(t, r), date: t.doneOn }));
  d.competencies.forEach((c) => { for (let l = 1; l <= c.current; l++) out.push({ label: `${short(c.title)} level ${l}`, xp: competencyXp(r), date: c.lastAssessed }); });
  d.log.forEach((e) => out.push({ label: `Shift log: ${e.title}`, xp: shiftXp(r) + (e.signOff ? signOffXp(r) : 0), date: e.date }));
  return out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

// Player level: level n starts at 100 * (n - 1)^2 XP, so each level takes a bit longer than the last.
export function playerLevel(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 100)) + 1;
  const from = 100 * (level - 1) ** 2, to = 100 * level ** 2;
  return { level, xp, from, to, pct: Math.round(((xp - from) / (to - from)) * 100) };
}

// Ranks follow the player level: the rank with the highest start level at or below yours. Just names for the game.
export function rankName(level: number, r: Rules = DEFAULT_RULES) {
  const ranks = (r.ranks.length ? r.ranks : DEFAULT_RULES.ranks).slice().sort((a, b) => a.level - b.level);
  return (ranks.filter((k) => k.level <= level).pop() ?? ranks[0]).name;
}

// Learn: Werklog notes that mention a card's keywords (in what you did, the equipment or what you learned).
export function notesFor(card: LearnCard, log: LogEntry[]) {
  const words = card.keywords.map((w) => w.toLowerCase()).filter((w) => w.length > 2);
  if (!words.length) return [];
  return log.filter((e) => { const hay = `${e.title} ${e.equipment} ${e.learned}`.toLowerCase(); return words.some((w) => hay.includes(w)); });
}

export const short = (title: string) => title.replace(/^BAR-BSS-/i, "");

export function trainingsFor(c: Competency, trainings: Training[]) {
  return trainings.filter((t) => t.competencies.includes(c.id));
}

// The boss fight: what stands between you and going offshore on GranMorgu.
export type BossReq = { label: string; done: boolean; detail: string };
export function bossFight(d: WorkDTO): { reqs: BossReq[]; done: number; unlocked: boolean } {
  const cow = d.trainings.filter((t) => /control of work/i.test(t.title));
  const cowDone = cow.filter((t) => t.status === "Done").length;
  const bosiet = d.trainings.find((t) => /bosiet/i.test(t.title));
  const hse = d.competencies.find((c) => /jobsite hse/i.test(c.title));
  const reqs: BossReq[] = [
    { label: "Control of Work (Noble)", done: cow.length > 0 && cowDone === cow.length, detail: `${cowDone} of ${cow.length || 3} modules done` },
    { label: "BOSIET offshore safety", done: bosiet?.status === "Done", detail: bosiet ? (bosiet.status === "Done" ? `Done${bosiet.doneOn ? " " + bosiet.doneOn : ""}` : bosiet.status) : "Not in Trainings yet" },
    { label: "Jobsite HSE level 1", done: (hse?.current ?? 0) >= 1, detail: hse ? `Now level ${hse.current}` : "Not in Competencies yet" },
  ];
  const done = reqs.filter((r) => r.done).length;
  return { reqs, done, unlocked: done === reqs.length };
}

// Level checklists, read from the to-do lists under each "L1 ...", "L1.2 ...", "L2" heading in a competency's Notion page.
// An item also counts as done when a linked training with the same name is Done in Trainings.
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export type LevelItem = CheckItem & { group: string; training: Training | null; viaTraining: boolean };
export type LevelPlan = { level: number; items: LevelItem[]; done: number; total: number; ready: boolean; reached: boolean };

export function levelPlans(c: Competency, trainings: Training[]): LevelPlan[] {
  const linked = trainingsFor(c, trainings);
  const byLevel = new Map<number, LevelItem[]>();
  for (const g of c.checklist) {
    for (const it of g.items) {
      const n = norm(it.text);
      const t = linked.find((t) => { const tn = norm(t.title); return tn.length > 4 && (n.includes(tn) || tn.includes(n)); }) ?? null;
      const viaTraining = !it.checked && t?.status === "Done";
      const arr = byLevel.get(g.level) ?? [];
      arr.push({ ...it, checked: it.checked || viaTraining, group: g.title, training: t, viaTraining });
      byLevel.set(g.level, arr);
    }
  }
  return [...byLevel.entries()].sort((a, b) => a[0] - b[0]).map(([level, items]) => {
    const done = items.filter((i) => i.checked).length;
    return { level, items, done, total: items.length, ready: items.length > 0 && done === items.length, reached: c.current >= level };
  });
}

// The level you are working toward now: the first one you haven't been signed off on.
export function nextPlan(c: Competency, trainings: Training[]) {
  return levelPlans(c, trainings).find((p) => !p.reached) ?? null;
}
