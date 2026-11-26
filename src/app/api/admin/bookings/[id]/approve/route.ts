// Authenticated admin approve endpoint — used by the inline Approve button on
// /dashboard/bookings. Same effect as the public token-gated route, but requires the caller
// to be the booking host or a workspace admin (via authorizeAdminBookingAction).

import { NextResponse, type NextRequest } from "next/server";
import { movedToMeetResponse } from "@/lib/meet-move";
import { getCurrentHost } from "@/lib/auth";
import { authorizeAdminBookingAction } from "@/lib/bookings/admin-access";
import { approvePendingBooking } from "@/lib/bookings/approve";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const caller = await getCurrentHost();
  if (!caller) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await context.params;
  // Moved to Meet: Suite must not touch this booking or its calendar event (src/lib/meet-move.ts).
  const moved = movedToMeetResponse(id);
  if (moved) return moved;
  const access = await authorizeAdminBookingAction(caller, id);
  if (!access.ok) {
    return NextResponse.json({ error: access.message }, { status: access.status });
  }

  const result = await approvePendingBooking({
    bookingId: id,
    decidedByHostId: caller.id,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}
