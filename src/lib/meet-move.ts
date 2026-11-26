import { NextResponse } from "next/server";

// One host's scheduling moves from Soul Suite to Meet in The Fibre (2026-11).
//
// Everything here is inert until the Suite deployment has MEET_MOVE_LIVE=1. Before that
// the only visible part is the approval panel on that host's dashboard.
//
// This repository is public, so nothing secret lives here. In particular the booking map
// (Suite booking id → Meet booking id) is NOT in the code: a Suite booking id is a cancel key
// for that booking, so the map arrives through the MEET_MOVE_BOOKINGS environment variable,
// produced by the import script on the day.
//
// Environment:
//   MEET_MOVE_LIVE=1          turn the redirects and the "moved" refusals on
//   MEET_MOVE_BOOKINGS        JSON {"<suiteBookingId>":["<meetBookingId>","<meetingTypeSlug>"],…}
//   MEET_MOVE_MEET_SLUG       the host's slug in Meet (default below)
//
// The map is read in Node route handlers only, never in middleware: it is several KB and
// grows with every booking, and edge middleware has a much smaller per-variable size limit.

/** The Suite host whose scheduling moves. */
export const MEET_MOVE_SUITE_HOST_ID = "cmomzubji0004la0444h7s7fa";
/** That host's public Suite slug — the first path segment of every link to redirect. */
export const MEET_MOVE_SUITE_SLUG = "tahirih-michot";
/** Meet's public origin (production). */
export const MEET_ORIGIN = "https://meet.thethread.app";
/** Bumped when the panel's wording changes; stored with the approval. */
export const MEET_MOVE_TEXT_VERSION = 1;

/** The host's slug in Meet. The import renames the Meet host to match Suite's slug. */
export function meetMoveMeetSlug(): string {
  const v = (process.env.MEET_MOVE_MEET_SLUG ?? "").trim();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(v) ? v : MEET_MOVE_SUITE_SLUG;
}

export function meetMoveLive(): boolean {
  return process.env.MEET_MOVE_LIVE === "1";
}

export function isMeetMoveHost(hostId: string | null | undefined): boolean {
  return hostId === MEET_MOVE_SUITE_HOST_ID;
}

export type MovedBooking = { meetId: string; mtSlug: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

let cachedRaw: string | undefined;
let cachedMap: Map<string, MovedBooking> = new Map();

/** Parse MEET_MOVE_BOOKINGS. A malformed entry is skipped, never thrown on: a bad env value
 *  must not take Suite's booking API down with it. */
export function parseMovedBookings(raw: string | undefined): Map<string, MovedBooking> {
  const out = new Map<string, MovedBooking>();
  if (!raw) return out;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    console.error("[meet-move] MEET_MOVE_BOOKINGS is not valid JSON; ignoring it");
    return out;
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const [suiteId, v] of Object.entries(json as Record<string, unknown>)) {
    if (!Array.isArray(v) || v.length < 2) continue;
    const [meetId, mtSlug] = v;
    if (typeof meetId !== "string" || !UUID.test(meetId)) continue;
    if (typeof mtSlug !== "string" || !SLUG.test(mtSlug)) continue;
    out.set(suiteId, { meetId, mtSlug });
  }
  return out;
}

export function movedBookings(): Map<string, MovedBooking> {
  const raw = process.env.MEET_MOVE_BOOKINGS;
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedMap = parseMovedBookings(raw);
  }
  return cachedMap;
}

/** The moved booking, when the move is live and this Suite booking is one of them. */
export function movedBooking(suiteBookingId: string): MovedBooking | null {
  if (!meetMoveLive()) return null;
  return movedBookings().get(suiteBookingId) ?? null;
}

/** Is this path one of the moved host's public pages? Used by the middleware. */
export function isMeetMovePath(pathname: string): boolean {
  if (!meetMoveLive()) return false;
  const first = pathname.split("/")[1] ?? "";
  return first.toLowerCase() === MEET_MOVE_SUITE_SLUG;
}

/**
 * Where an old Suite link of the moved host goes in Meet. `bookings` is the parsed map, or
 * null when the caller cannot read it (the middleware handles the 1–2 segment paths only).
 *
 *   /{slug}                                   → /{meetSlug}                       (query kept)
 *   /{slug}/{mt}                              → /{meetSlug}/{mt}                  (query kept)
 *   /{slug}/{mt}/confirmed/{id}               → /{meetSlug}/{mt}/confirmed/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/cancel        → /{meetSlug}/{mt}/cancel/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/reschedule    → /{meetSlug}/{mt}/confirmed/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/calendar.ics  → /{meetSlug}/{mt}/confirmed/{meetId}
 *
 * A booking id that is not in the map lands on the meeting type's page; anything else on
 * the host's page. Meet's confirmed and cancel pages, opened without their token, show the
 * meeting with an "Email me a link" button, so no Meet token is ever needed here.
 */
export function meetMoveTarget(
  pathname: string,
  search: string,
  bookings: Map<string, MovedBooking> | null,
): string {
  const meetSlug = meetMoveMeetSlug();
  const parts = pathname.split("/").filter(Boolean).map((p) => decodeURIComponentSafe(p));
  const mt = parts[1] && SLUG.test(parts[1]) ? parts[1] : null;
  if (parts.length <= 1) return `${MEET_ORIGIN}/${meetSlug}${search}`;
  if (parts.length === 2) return mt ? `${MEET_ORIGIN}/${meetSlug}/${mt}${search}` : `${MEET_ORIGIN}/${meetSlug}`;
  if (parts[2] === "confirmed" && parts[3]) {
    const moved = bookings?.get(parts[3]) ?? null;
    if (!moved) return mt ? `${MEET_ORIGIN}/${meetSlug}/${mt}` : `${MEET_ORIGIN}/${meetSlug}`;
    const page = parts[4] === "cancel" ? "cancel" : "confirmed";
    return `${MEET_ORIGIN}/${meetSlug}/${moved.mtSlug}/${page}/${moved.meetId}`;
  }
  return mt ? `${MEET_ORIGIN}/${meetSlug}/${mt}` : `${MEET_ORIGIN}/${meetSlug}`;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * The refusal for any Suite action on a moved booking — cancel, reschedule, approve, decline,
 * alternative, location, invoice and admin actions. Required, not tidiness: Suite's cancel
 * and reschedule still act on the shared Google Calendar event that Meet now owns, and would
 * email the client from Suite. Returns null when the booking has not moved (or the move is
 * not live), so the caller carries on as before.
 */
export function movedToMeetResponse(suiteBookingId: string, opts: { html?: boolean } = {}): NextResponse | null {
  const moved = movedBooking(suiteBookingId);
  if (!moved) return null;
  const url = `${MEET_ORIGIN}/${meetMoveMeetSlug()}/${moved.mtSlug}/confirmed/${moved.meetId}`;
  const message = "This booking has moved to Meet. Please manage it there.";
  if (opts.html) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moved to Meet</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5"><h1 style="font-size:1.25rem">This booking has moved to Meet</h1><p>Soul Suite no longer handles it. You can see and manage it in Meet.</p><p><a href="${url}">Open the booking in Meet</a></p></body></html>`;
    return new NextResponse(html, { status: 410, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  return NextResponse.json({ error: message, movedTo: url }, { status: 410 });
}

/** The approval as stored in the host's Supabase Auth app_metadata.meet_move. */
export type MeetMoveApproval = {
  approved_at: string;
  text_version: number;
  counts: MeetMoveCounts;
};

export type MeetMoveCounts = {
  meetingTypes: number;
  bookings: number;
  upcoming: number;
  people: number;
  teamMeetingTypes: number;
};

export function readMeetMoveApproval(appMetadata: unknown): MeetMoveApproval | null {
  if (!appMetadata || typeof appMetadata !== "object") return null;
  const v = (appMetadata as Record<string, unknown>).meet_move;
  if (!v || typeof v !== "object") return null;
  const a = v as Partial<MeetMoveApproval>;
  return typeof a.approved_at === "string" ? (a as MeetMoveApproval) : null;
}
