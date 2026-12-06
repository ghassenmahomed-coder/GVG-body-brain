// Turns what you typed or picked as "when" into Todoist's due fields.
// Picked dates come as "2026-12-07" or "2026-12-07 17:00". Typed words can be Dutch or English:
// Todoist reads due_string in English unless due_lang says otherwise, so Dutch words got refused.
const NL = /\b(vandaag|morgen|overmorgen|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|elke|iedere|volgende|over \d|januari|februari|maart|mei|juni|juli|augustus|oktober|om \d|uur|middag|avond|ochtend|week|maand)\b/i;

export function dueFields(s: string): { due_string: string; due_lang?: string } {
  const v = s.trim().slice(0, 100);
  if (/^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2})?$/.test(v)) return { due_string: v, due_lang: "en" };
  return NL.test(v) ? { due_string: v, due_lang: "nl" } : { due_string: v };
}
