// Server-only half of src/lib/meet-move.ts: the counts shown in the approval panel and the
// approval stamp itself. Kept apart so the middleware's import stays free of Prisma.
//
// The approval lives in the host's Supabase Auth app_metadata (meet_move: { approved_at,
// text_version, counts }). A user cannot edit their own app_metadata, so the stamp can be
// trusted, and no Suite schema change is needed. The import script reads it read-only from
// auth.users.raw_app_meta_data and refuses to move anything without it.

import { prisma } from "@/lib/prisma";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import {
  MEET_MOVE_TEXT_VERSION,
  readMeetMoveApproval,
  type MeetMoveApproval,
  type MeetMoveCounts,
} from "@/lib/meet-move";

/** What moves: the host's own (personal) meeting types and every booking on them. Team
 *  meeting types the host is one of several hosts on stay in Suite, and are counted apart. */
export async function meetMoveCounts(hostId: string): Promise<MeetMoveCounts> {
  const now = new Date();
  const onOwnTypes = { hostId, meetingType: { scope: "PERSONAL" as const, hostId } };
  const [meetingTypes, bookings, upcoming, emails, teamMeetingTypes] = await Promise.all([
    prisma.meetingType.count({ where: { scope: "PERSONAL", hostId } }),
    prisma.booking.count({ where: onOwnTypes }),
    prisma.booking.count({
      where: { ...onOwnTypes, startsAt: { gt: now }, status: { in: ["CONFIRMED", "RESCHEDULED", "PENDING_APPROVAL"] } },
    }),
    prisma.booking.findMany({ where: onOwnTypes, select: { inviteeEmail: true }, distinct: ["inviteeEmail"] }),
    prisma.meetingType.count({ where: { scope: "PROJECT", assignedHostIds: { has: hostId } } }),
  ]);
  const people = new Set(emails.map((e) => e.inviteeEmail.trim().toLowerCase())).size;
  return { meetingTypes, bookings, upcoming, people, teamMeetingTypes };
}

/** The stored approval, or null. A failed read is null too: the panel then simply asks. */
export async function getMeetMoveApproval(authUserId: string): Promise<MeetMoveApproval | null> {
  try {
    const svc = createSupabaseServiceClient();
    const { data, error } = await svc.auth.admin.getUserById(authUserId);
    if (error || !data.user) return null;
    return readMeetMoveApproval(data.user.app_metadata);
  } catch (e) {
    console.error("[meet-move] reading the approval failed", e);
    return null;
  }
}

/** Stamp the approval, merging into the existing app_metadata (its other keys are kept).
 *  Idempotent: an existing approval is returned unchanged. */
export async function saveMeetMoveApproval(
  authUserId: string,
  counts: MeetMoveCounts,
): Promise<{ ok: true; approval: MeetMoveApproval } | { ok: false; message: string }> {
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc.auth.admin.getUserById(authUserId);
  if (error || !data.user) return { ok: false, message: "Could not read your account." };
  const existing = readMeetMoveApproval(data.user.app_metadata);
  if (existing) return { ok: true, approval: existing };
  const approval: MeetMoveApproval = {
    approved_at: new Date().toISOString(),
    text_version: MEET_MOVE_TEXT_VERSION,
    counts,
  };
  const { error: upErr } = await svc.auth.admin.updateUserById(authUserId, {
    app_metadata: { ...(data.user.app_metadata ?? {}), meet_move: approval },
  });
  if (upErr) {
    console.error("[meet-move] saving the approval failed", upErr.message);
    return { ok: false, message: "Could not save your approval. Please try again." };
  }
  return { ok: true, approval };
}
