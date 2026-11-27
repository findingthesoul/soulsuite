import { NextResponse } from "next/server";

// Hosts' scheduling moves from Soul Suite to Meet in The Fibre (2026-11), one host at a time.
//
// Everything here is inert for a host until that host's move is live. Before that the only
// visible part is the approval panel on that host's dashboard.
//
// This repository is public, so nothing secret lives here. In particular the booking map
// (Suite booking id → Meet booking id) is NOT in the code: a Suite booking id is a cancel key
// for that booking, so the map arrives through the MEET_MOVE_BOOKINGS environment variable,
// produced by the import script on the day.
//
// Environment:
//   MEET_MOVE_LIVE=1          the FIRST host's (Tahirih's) move is live: redirects + refusals
//   MEET_MOVE_MEET_SLUG       the first host's slug in Meet (default tahirih-michot)
//   MEET_MOVE_HOSTS           every further host, JSON keyed by the Suite slug:
//                               {"<suiteSlug>":{"hostId":"<Suite Host.id>","meetSlug":"<Meet slug>",
//                                               "live":false,"historyOnly":true}, …}
//                             An entry shows that host the approval panel. "live": true turns
//                             their redirects and refusals on. "historyOnly": true = their Suite
//                             meeting types came over ARCHIVED (not bookable in Meet), so an old
//                             meeting-type link forwards to their Meet page, not to the type.
//                             An entry for "tahirih-michot" replaces the two variables above.
//   MEET_MOVE_BOOKINGS        JSON {"<suiteBookingId>":["<meetBookingId>","<meetingTypeSlug>"],…}
//                             for every moved host. A third element names the Suite slug of the
//                             booking's host ["<meetId>","<mtSlug>","<suiteSlug>"]; without it the
//                             booking is the first host's (the format before MEET_MOVE_HOSTS).
//
// The booking map is read in Node route handlers only, never in middleware: it is several KB
// and grows with every booking, and edge middleware has a much smaller per-variable size limit.
// MEET_MOVE_HOSTS is a few hundred bytes and is read in the middleware too.

/** The first host whose scheduling moves (Tahirih), configured by MEET_MOVE_LIVE / _MEET_SLUG. */
export const MEET_MOVE_SUITE_HOST_ID = "cmomzubji0004la0444h7s7fa";
/** That host's public Suite slug — the first path segment of every link to redirect. */
export const MEET_MOVE_SUITE_SLUG = "tahirih-michot";
/** Meet's public origin (production). */
export const MEET_ORIGIN = "https://meet.thethread.app";
/** Bumped when the panel's wording changes; stored with the approval. */
export const MEET_MOVE_TEXT_VERSION = 1;
/** The panel's wording for a history-only move (its own text, so its own version). */
export const MEET_MOVE_HISTORY_TEXT_VERSION = 2;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const SUITE_ID = /^c[a-z0-9]{20,32}$/;

/** One host's move. */
export type MeetMoveHost = {
  /** The host's Suite slug: the first path segment of their links. */
  suiteSlug: string;
  /** Suite Host.id: who sees the approval panel and may approve. */
  hostId: string;
  /** The host's slug in Meet. */
  meetSlug: string;
  /** Redirects and "moved" refusals on. */
  live: boolean;
  /** The host's Suite meeting types came over archived: type links go to the host page. */
  historyOnly: boolean;
};

/** The first host's slug in Meet. The import renamed their Meet host to match Suite's. */
export function meetMoveMeetSlug(): string {
  const v = (process.env.MEET_MOVE_MEET_SLUG ?? "").trim();
  return SLUG.test(v) ? v : MEET_MOVE_SUITE_SLUG;
}

function firstHost(): MeetMoveHost {
  return {
    suiteSlug: MEET_MOVE_SUITE_SLUG,
    hostId: MEET_MOVE_SUITE_HOST_ID,
    meetSlug: meetMoveMeetSlug(),
    live: process.env.MEET_MOVE_LIVE === "1",
    historyOnly: false,
  };
}

/** Parse MEET_MOVE_HOSTS. A malformed entry is skipped, never thrown on: a bad env value must
 *  not take Suite down with it. */
export function parseMeetMoveHosts(raw: string | undefined): MeetMoveHost[] {
  const out: MeetMoveHost[] = [];
  if (!raw || !raw.trim()) return out;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    console.error("[meet-move] MEET_MOVE_HOSTS is not valid JSON; ignoring it");
    return out;
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  const seenIds = new Set<string>();
  for (const [suiteSlug, v] of Object.entries(json as Record<string, unknown>)) {
    const e = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    const hostId = typeof e?.hostId === "string" ? e.hostId : "";
    const meetSlug = typeof e?.meetSlug === "string" ? e.meetSlug.trim() : "";
    if (!e || !SLUG.test(suiteSlug) || !SUITE_ID.test(hostId) || !SLUG.test(meetSlug) || seenIds.has(hostId)) {
      console.error(`[meet-move] MEET_MOVE_HOSTS: skipping a malformed entry "${suiteSlug}"`);
      continue;
    }
    seenIds.add(hostId);
    out.push({ suiteSlug, hostId, meetSlug, live: e.live === true, historyOnly: e.historyOnly === true });
  }
  return out;
}

let cachedHostsKey: string | undefined;
let cachedHosts: MeetMoveHost[] = [];

/** Every host with a move: the first host (unless MEET_MOVE_HOSTS names it) plus MEET_MOVE_HOSTS. */
export function meetMoveHosts(): MeetMoveHost[] {
  const key = JSON.stringify([process.env.MEET_MOVE_HOSTS, process.env.MEET_MOVE_LIVE, process.env.MEET_MOVE_MEET_SLUG]);
  if (key !== cachedHostsKey) {
    cachedHostsKey = key;
    const listed = parseMeetMoveHosts(process.env.MEET_MOVE_HOSTS);
    const firstListed = listed.some((h) => h.suiteSlug === MEET_MOVE_SUITE_SLUG || h.hostId === MEET_MOVE_SUITE_HOST_ID);
    cachedHosts = firstListed ? listed : [firstHost(), ...listed];
  }
  return cachedHosts;
}

export function meetMoveHostBySlug(suiteSlug: string | null | undefined): MeetMoveHost | null {
  if (!suiteSlug) return null;
  const s = suiteSlug.toLowerCase();
  return meetMoveHosts().find((h) => h.suiteSlug === s) ?? null;
}

export function meetMoveHostById(hostId: string | null | undefined): MeetMoveHost | null {
  if (!hostId) return null;
  return meetMoveHosts().find((h) => h.hostId === hostId) ?? null;
}

/** Does this Suite host have a move (and so see the approval panel)? */
export function isMeetMoveHost(hostId: string | null | undefined): boolean {
  return meetMoveHostById(hostId) !== null;
}

/** The host's own page in Meet. */
export function meetMoveHostUrl(host: MeetMoveHost): string {
  return `${MEET_ORIGIN}/${host.meetSlug}`;
}

export type MovedBooking = { meetId: string; mtSlug: string; suiteSlug: string };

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
    const [meetId, mtSlug, suiteSlug] = v as unknown[];
    if (typeof meetId !== "string" || !UUID.test(meetId)) continue;
    if (typeof mtSlug !== "string" || !SLUG.test(mtSlug)) continue;
    if (suiteSlug !== undefined && (typeof suiteSlug !== "string" || !SLUG.test(suiteSlug))) continue;
    out.set(suiteId, { meetId, mtSlug, suiteSlug: (suiteSlug as string | undefined) ?? MEET_MOVE_SUITE_SLUG });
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

/** The moved booking with its host, when that host's move is live and this Suite booking is
 *  one of theirs. */
export function movedBooking(suiteBookingId: string): (MovedBooking & { host: MeetMoveHost }) | null {
  const b = movedBookings().get(suiteBookingId);
  if (!b) return null;
  const host = meetMoveHostBySlug(b.suiteSlug);
  if (!host?.live) return null;
  return { ...b, host };
}

/** The live moved host whose public pages this path is under, or null. */
export function meetMovePathHost(pathname: string): MeetMoveHost | null {
  const host = meetMoveHostBySlug(pathname.split("/")[1] ?? "");
  return host?.live ? host : null;
}

/** Is this path one of a live moved host's public pages? Used by the middleware. */
export function isMeetMovePath(pathname: string): boolean {
  return meetMovePathHost(pathname) !== null;
}

/**
 * Where an old Suite link of a moved host goes in Meet. `bookings` is the parsed map, or null
 * when the caller cannot read it (the middleware handles the 1–2 segment paths only).
 *
 *   /{slug}                                   → /{meetSlug}                       (query kept)
 *   /{slug}/{mt}                              → /{meetSlug}/{mt}                  (query kept)
 *   /{slug}/{mt}/confirmed/{id}               → /{meetSlug}/{mt}/confirmed/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/cancel        → /{meetSlug}/{mt}/cancel/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/reschedule    → /{meetSlug}/{mt}/confirmed/{meetId}
 *   /{slug}/{mt}/confirmed/{id}/calendar.ics  → /{meetSlug}/{mt}/confirmed/{meetId}
 *
 * A history-only host's meeting types are archived in Meet (no page), so /{slug}/{mt} goes to
 * /{meetSlug}. A booking id that is not in the map, or is another host's, lands where the
 * meeting type's link would; anything else on the host's page. Meet's confirmed and cancel
 * pages, opened without their token, show the meeting with an "Email me a link" button, so
 * no Meet token is ever needed here.
 */
export function meetMoveTarget(
  pathname: string,
  search: string,
  bookings: Map<string, MovedBooking> | null,
): string {
  const parts = pathname.split("/").filter(Boolean).map((p) => decodeURIComponentSafe(p));
  const host = meetMoveHostBySlug(parts[0] ?? "");
  if (!host) return MEET_ORIGIN;
  const hostUrl = meetMoveHostUrl(host);
  const mt = parts[1] && SLUG.test(parts[1]) && !host.historyOnly ? parts[1] : null;
  const typeUrl = mt ? `${hostUrl}/${mt}` : hostUrl;
  if (parts.length <= 1) return `${hostUrl}${search}`;
  if (parts.length === 2) return mt ? `${typeUrl}${search}` : hostUrl;
  if (parts[2] === "confirmed" && parts[3]) {
    const moved = bookings?.get(parts[3]) ?? null;
    if (!moved || moved.suiteSlug !== host.suiteSlug) return typeUrl;
    const page = parts[4] === "cancel" ? "cancel" : "confirmed";
    return `${hostUrl}/${moved.mtSlug}/${page}/${moved.meetId}`;
  }
  return typeUrl;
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
 * email the client from Suite. Returns null when the booking has not moved (or its host's
 * move is not live), so the caller carries on as before.
 */
export function movedToMeetResponse(suiteBookingId: string, opts: { html?: boolean } = {}): NextResponse | null {
  const moved = movedBooking(suiteBookingId);
  if (!moved) return null;
  const url = `${meetMoveHostUrl(moved.host)}/${moved.mtSlug}/confirmed/${moved.meetId}`;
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
