import { NextResponse } from "next/server";
import { GET as getToday } from "../today/route";
import { buildItems, type TodayDTO } from "@/lib/today";
import { AREA_ORDER, TIMEZONE, WEEK, type AreaId } from "@/lib/config";

export const dynamic = "force-dynamic";

// Public, read-only summary for the iPhone Home Screen widget.
// It holds counts and colours per body part only: no titles, names, mail or amounts,
// so it is safe without the passcode. Everything else still needs the login.

// The server runs in UTC; shift "now" so day maths match Galayn's own clock.
function localNow(): Date {
  const now = new Date();
  const wall = new Date(now.toLocaleString("en-US", { timeZone: TIMEZONE }));
  const utc = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(now.getTime() + (wall.getTime() - utc.getTime()));
}

export async function GET() {
  const data = (await (await getToday()).json()) as TodayDTO;
  const now = localNow();
  const items = buildItems(data, [], null, now);
  const areas = {} as Record<AreaId, { glow: number; sev: 0 | 1 | 2 }>;
  AREA_ORDER.forEach((a) => (areas[a] = { glow: 0, sev: 0 }));
  items.forEach((i) => {
    if (i.sev < 1) return;
    areas[i.area].glow += 1;
    if (i.sev > areas[i.area].sev) areas[i.area].sev = i.sev;
  });
  // Gym day comes from the Weekschema (the app itself checks if you already trained).
  const gymDay = WEEK.gymDays.includes(now.getDay());
  if (gymDay) {
    areas.muscles.glow += 1;
    areas.muscles.sev = Math.max(areas.muscles.sev, 1) as 0 | 1 | 2;
  }
  const total = AREA_ORDER.reduce((n, a) => n + areas[a].glow, 0);
  const late = items.filter((i) => i.sev === 2).length;
  return NextResponse.json(
    { areas, total, late, gymDay, ok: data.errors.length === 0, at: new Date().toISOString() },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
}
