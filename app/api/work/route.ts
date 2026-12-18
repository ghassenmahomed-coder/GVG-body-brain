import { NextResponse } from "next/server";
import { listWork } from "@/lib/notion";
import { fail } from "@/lib/http";

export const dynamic = "force-dynamic";

// Work – Halliburton from Notion. Read-only: the app never changes your competencies or trainings.
export async function GET() {
  try {
    return NextResponse.json({ ...(await listWork()), fetchedAt: new Date().toISOString() });
  } catch (e) {
    return fail(e);
  }
}
