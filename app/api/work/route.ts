import { NextResponse } from "next/server";
import { listExpiry, listWork } from "@/lib/notion";
import { todoist } from "@/lib/todoist";
import { WORK_PROJECT } from "@/lib/config";
import { isShift, type WorkTask, type WorkTodoist } from "@/lib/work";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

// Shifts and work to-dos: every open task in the Halliburton project in Todoist (edit them there).
async function workTodoist(): Promise<WorkTodoist> {
  try {
    const [tasks, projects] = await Promise.all([todoist.tasks(), todoist.projects()]);
    const ids = new Set(projects.filter((p) => WORK_PROJECT.test(p.name)).map((p) => p.id));
    const rows: WorkTask[] = tasks.filter((t) => ids.has(t.project_id)).map((t) => ({
      id: t.id,
      title: t.content,
      due: t.due ? t.due.datetime || t.due.date : null,
      timed: !!t.due && (t.due.datetime || t.due.date).includes("T"),
      minutes: t.duration ? (t.duration.unit === "day" ? t.duration.amount * 1440 : t.duration.amount) : null,
      url: `https://app.todoist.com/app/task/${t.id}`,
    }));
    const by = (a: WorkTask, b: WorkTask) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
    const first = [...ids][0];
    return {
      shifts: rows.filter((r) => isShift(r.title) && r.due).sort(by),
      tasks: rows.filter((r) => !(isShift(r.title) && r.due)).sort(by),
      projectUrl: first ? `https://app.todoist.com/app/project/${first}` : null,
    };
  } catch (e) {
    return { shifts: [], tasks: [], projectUrl: null, error: "Todoist: " + String((e as Error)?.message || e) };
  }
}

// Work – Halliburton from Notion, plus shifts and work to-dos from Todoist. Read-only.
export async function GET() {
  try {
    // Work certificates are rows in Expiry Dates with Type "Work certificate".
    const [work, td, exp] = await Promise.all([listWork(), workTodoist(), listExpiry().catch(() => [])]);
    const certs = exp.filter((e) => e.type === "Work certificate").map((e) => ({ id: e.id, url: e.url, document: e.document, expires: e.expires, notes: e.notes }));
    return NextResponse.json({ ...work, todoist: td, certs, fetchedAt: new Date().toISOString() });
  } catch (e) {
    return fail(e);
  }
}
