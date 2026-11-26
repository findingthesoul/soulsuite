// POST /api/settings/meet-move
//
// The host whose scheduling moves to Meet approves the move from the panel on their
// dashboard (src/app/dashboard/meet-move-panel.tsx). Only that host may call it; the counts
// are worked out here, never taken from the request. Under /api/settings, so the middleware's
// session refresh covers it. Same shape as api/settings/theme.

import { NextResponse } from "next/server";
import { getCurrentHost } from "@/lib/auth";
import { isMeetMoveHost } from "@/lib/meet-move";
import { meetMoveCounts, saveMeetMoveApproval } from "@/lib/meet-move-server";

export async function POST() {
  const host = await getCurrentHost();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!isMeetMoveHost(host.id)) return NextResponse.json({ error: "not available" }, { status: 403 });

  const counts = await meetMoveCounts(host.id);
  const result = await saveMeetMoveApproval(host.authUserId, counts);
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 500 });
  return NextResponse.json({ ok: true, approvedAt: result.approval.approved_at });
}
