// POST /api/settings/meet-move
//
// A host whose scheduling moves to Meet approves the move from the panel on their dashboard
// (src/app/dashboard/meet-move-panel.tsx). Only a host with a move may call it, for
// themselves; the counts and the wording's version are worked out here, never taken from
// the request. Under /api/settings, so the middleware's
// session refresh covers it. Same shape as api/settings/theme.

import { NextResponse } from "next/server";
import { getCurrentHost } from "@/lib/auth";
import { MEET_MOVE_HISTORY_TEXT_VERSION, MEET_MOVE_TEXT_VERSION, meetMoveHostById } from "@/lib/meet-move";
import { meetMoveCounts, saveMeetMoveApproval } from "@/lib/meet-move-server";

export async function POST() {
  const host = await getCurrentHost();
  if (!host) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const move = meetMoveHostById(host.id);
  if (!move) return NextResponse.json({ error: "not available" }, { status: 403 });

  const counts = await meetMoveCounts(host.id);
  const textVersion = move.historyOnly ? MEET_MOVE_HISTORY_TEXT_VERSION : MEET_MOVE_TEXT_VERSION;
  const result = await saveMeetMoveApproval(host.authUserId, counts, textVersion);
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: 500 });
  return NextResponse.json({ ok: true, approvedAt: result.approval.approved_at });
}
