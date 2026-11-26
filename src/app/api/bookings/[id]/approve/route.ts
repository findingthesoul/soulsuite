// Public token-gated approval endpoint. The host receives an email with an Approve URL
// containing the per-booking approvalToken; clicking it confirms the booking and runs the
// standard finalize path (Google event + invitee confirmation email).
//
// We support both GET (email click) and POST (programmatic). Idempotent on already-CONFIRMED.

import { NextResponse, type NextRequest } from "next/server";
import { movedToMeetResponse } from "@/lib/meet-move";
import { prisma } from "@/lib/prisma";
import { approvePendingBooking } from "@/lib/bookings/approve";
import { publicEnv } from "@/lib/env";

async function handle(request: NextRequest, id: string): Promise<NextResponse> {
  const token = request.nextUrl.searchParams.get("token");
  if (!token) return new NextResponse("Missing token.", { status: 400 });

  const booking = await prisma.booking.findUnique({
    where: { id },
    select: { approvalToken: true, hostId: true, meetingType: { select: { slug: true } }, host: { select: { slug: true } }, project: { select: { slug: true } } },
  });
  if (!booking || !booking.approvalToken || booking.approvalToken !== token) {
    return new NextResponse("Invalid or expired link.", { status: 403 });
  }

  const result = await approvePendingBooking({
    bookingId: id,
    decidedByHostId: booking.hostId,
  });
  if (!result.ok) return new NextResponse(result.message, { status: result.status });

  // GET clicks land on a friendly confirmation page; POSTs get JSON.
  if (request.method === "GET") {
    const slug = booking.project?.slug ?? booking.host.slug;
    const url = `${publicEnv.NEXT_PUBLIC_APP_URL}/${slug}/${booking.meetingType.slug}/confirmed/${id}?approved=1`;
    return NextResponse.redirect(url, 303);
  }
  return NextResponse.json({ ok: true });
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  // Moved to Meet: Suite must not touch this booking or its calendar event (src/lib/meet-move.ts).
  const moved = movedToMeetResponse(id, { html: true });
  if (moved) return moved;
  return handle(request, id);
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  // Moved to Meet: Suite must not touch this booking or its calendar event (src/lib/meet-move.ts).
  const moved = movedToMeetResponse(id);
  if (moved) return moved;
  return handle(request, id);
}
