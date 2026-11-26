// GET /api/meet-move/go
//
// Reached only through the middleware's rewrite of a moved host's booking links
// (/{slug}/{mt}/confirmed/{id}[/cancel|/reschedule|/calendar.ics]). Reads the booking map from
// MEET_MOVE_BOOKINGS here, in Node, and answers with a 307 to the same booking in Meet.
// See src/lib/meet-move.ts.

import { NextResponse, type NextRequest } from "next/server";
import { MEET_MOVE_SUITE_SLUG, meetMoveLive, meetMoveTarget, movedBookings } from "@/lib/meet-move";

export const dynamic = "force-dynamic";

function go(request: NextRequest) {
  const path = request.headers.get("x-meet-move-path") ?? "";
  const first = (path.split("/")[1] ?? "").toLowerCase();
  if (!meetMoveLive() || first !== MEET_MOVE_SUITE_SLUG) {
    return new NextResponse("Not found", { status: 404 });
  }
  return NextResponse.redirect(meetMoveTarget(path, "", movedBookings()), 307);
}

export const GET = go;
export const HEAD = go;
