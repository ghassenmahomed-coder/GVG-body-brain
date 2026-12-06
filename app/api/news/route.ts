import { NextResponse } from "next/server";
import { loadNews, type NewsDTO } from "@/lib/news";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Feeds are cached for 3 hours by fetch; this keeps one warm copy per server for 20 minutes on top.
let memo: NewsDTO | null = null;
export async function GET(req: Request) {
  try {
    const fresh = new URL(req.url).searchParams.has("fresh");
    if (!memo || fresh || Date.now() - memo.fetchedAt > 20 * 60_000) memo = await loadNews();
    return NextResponse.json(memo);
  } catch (e) {
    return fail(e);
  }
}
