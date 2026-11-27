import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isMeetMoveHost,
  isMeetMovePath,
  meetMoveHostById,
  meetMoveTarget,
  movedToMeetResponse,
  parseMeetMoveHosts,
  parseMovedBookings,
} from "./meet-move";

// Made-up ids: the real map only ever lives in the Vercel environment.
const SUITE_ID = "cxxxxxxxxxxxxxxxxxxxxxxxx";
const MEET_ID = "11111111-2222-4333-8444-555555555555";
const MAP = JSON.stringify({ [SUITE_ID]: [MEET_ID, "some-type"], bad: ["not-a-uuid", "x"] });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parseMovedBookings", () => {
  it("keeps valid entries and skips malformed ones", () => {
    const m = parseMovedBookings(MAP);
    expect(m.get(SUITE_ID)).toEqual({ meetId: MEET_ID, mtSlug: "some-type", suiteSlug: "tahirih-michot" });
    expect(m.has("bad")).toBe(false);
  });
  it("survives invalid JSON", () => {
    expect(parseMovedBookings("{nope").size).toBe(0);
    expect(parseMovedBookings(undefined).size).toBe(0);
  });
});

describe("meetMoveTarget", () => {
  const map = parseMovedBookings(MAP);
  const base = "https://meet.thethread.app/tahirih-michot";
  it("maps the host and type pages, keeping the query", () => {
    expect(meetMoveTarget("/tahirih-michot", "", null)).toBe(base);
    expect(meetMoveTarget("/tahirih-michot/some-type", "?a=1", null)).toBe(`${base}/some-type?a=1`);
  });
  it("maps booking links through the map", () => {
    const b = `/tahirih-michot/some-type/confirmed/${SUITE_ID}`;
    expect(meetMoveTarget(b, "", map)).toBe(`${base}/some-type/confirmed/${MEET_ID}`);
    expect(meetMoveTarget(`${b}/cancel`, "", map)).toBe(`${base}/some-type/cancel/${MEET_ID}`);
    expect(meetMoveTarget(`${b}/reschedule`, "", map)).toBe(`${base}/some-type/confirmed/${MEET_ID}`);
    expect(meetMoveTarget(`${b}/calendar.ics`, "", map)).toBe(`${base}/some-type/confirmed/${MEET_ID}`);
  });
  it("sends an unknown booking to the type page", () => {
    expect(meetMoveTarget("/tahirih-michot/some-type/confirmed/unknown", "", map)).toBe(`${base}/some-type`);
  });
  it("follows MEET_MOVE_MEET_SLUG", () => {
    vi.stubEnv("MEET_MOVE_MEET_SLUG", "other-slug");
    expect(meetMoveTarget("/tahirih-michot", "", null)).toBe("https://meet.thethread.app/other-slug");
  });
});

describe("live switch", () => {
  it("is inert without MEET_MOVE_LIVE=1", () => {
    vi.stubEnv("MEET_MOVE_BOOKINGS", MAP);
    expect(isMeetMovePath("/tahirih-michot")).toBe(false);
    expect(movedToMeetResponse(SUITE_ID)).toBeNull();
  });
  it("refuses a moved booking with 410 when live, and only that one", () => {
    vi.stubEnv("MEET_MOVE_LIVE", "1");
    vi.stubEnv("MEET_MOVE_BOOKINGS", MAP);
    expect(isMeetMovePath("/tahirih-michot/x")).toBe(true);
    expect(isMeetMovePath("/someone-else")).toBe(false);
    expect(movedToMeetResponse(SUITE_ID)?.status).toBe(410);
    expect(movedToMeetResponse("cother")).toBeNull();
  });
});

// ── More than one host (MEET_MOVE_HOSTS) ─────────────────────────────────────
// Made-up ids again; only the first host's id is in the code.
const FIRST_HOST_ID = "cmomzubji0004la0444h7s7fa";
const OTHER_HOST_ID = "cxxxxxxxxxxxxxxxxxxxxxxx1";
const OTHER_BOOKING = "cyyyyyyyyyyyyyyyyyyyyyyy1";
const OTHER_MEET_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const HOSTS = (live: boolean, historyOnly = true) =>
  JSON.stringify({ someone: { hostId: OTHER_HOST_ID, meetSlug: "someone-in-meet", live, historyOnly } });
const BOTH = JSON.stringify({
  [SUITE_ID]: [MEET_ID, "some-type"],
  [OTHER_BOOKING]: [OTHER_MEET_ID, "their-type", "someone"],
});

describe("parseMeetMoveHosts", () => {
  it("keeps valid entries and skips malformed ones", () => {
    const raw = JSON.stringify({
      someone: { hostId: OTHER_HOST_ID, meetSlug: "someone-in-meet", live: true },
      "Bad Slug": { hostId: OTHER_HOST_ID, meetSlug: "x" },
      noid: { meetSlug: "x" },
      badmeet: { hostId: "cxxxxxxxxxxxxxxxxxxxxxxx2", meetSlug: "Not A Slug" },
    });
    expect(parseMeetMoveHosts(raw)).toEqual([
      { suiteSlug: "someone", hostId: OTHER_HOST_ID, meetSlug: "someone-in-meet", live: true, historyOnly: false },
    ]);
  });
  it("survives invalid JSON", () => {
    expect(parseMeetMoveHosts("{nope")).toEqual([]);
    expect(parseMeetMoveHosts(undefined)).toEqual([]);
  });
});

describe("the first host without MEET_MOVE_HOSTS (the 1.27.0 configuration)", () => {
  it("is the only host, configured by MEET_MOVE_LIVE and MEET_MOVE_MEET_SLUG", () => {
    expect(isMeetMoveHost(FIRST_HOST_ID)).toBe(true);
    expect(isMeetMoveHost(OTHER_HOST_ID)).toBe(false);
    expect(meetMoveHostById(FIRST_HOST_ID)).toMatchObject({ meetSlug: "tahirih-michot", live: false, historyOnly: false });
    vi.stubEnv("MEET_MOVE_LIVE", "1");
    vi.stubEnv("MEET_MOVE_MEET_SLUG", "other-slug");
    expect(meetMoveHostById(FIRST_HOST_ID)).toMatchObject({ meetSlug: "other-slug", live: true });
  });
});

describe("a second host", () => {
  it("shows the panel before the move is live, and redirects nothing", () => {
    vi.stubEnv("MEET_MOVE_HOSTS", HOSTS(false));
    vi.stubEnv("MEET_MOVE_BOOKINGS", BOTH);
    expect(isMeetMoveHost(OTHER_HOST_ID)).toBe(true);
    expect(isMeetMoveHost(FIRST_HOST_ID)).toBe(true); // the first host is still there
    expect(isMeetMovePath("/someone")).toBe(false);
    expect(movedToMeetResponse(OTHER_BOOKING)).toBeNull();
  });
  it("goes live on its own, without the first host", () => {
    vi.stubEnv("MEET_MOVE_HOSTS", HOSTS(true));
    vi.stubEnv("MEET_MOVE_BOOKINGS", BOTH);
    expect(isMeetMovePath("/someone/x")).toBe(true);
    expect(isMeetMovePath("/tahirih-michot")).toBe(false);
    expect(movedToMeetResponse(OTHER_BOOKING)?.status).toBe(410);
    expect(movedToMeetResponse(SUITE_ID)).toBeNull();
  });
  it("history only: type links land on the host page, booking links on the booking", () => {
    vi.stubEnv("MEET_MOVE_HOSTS", HOSTS(true));
    const map = parseMovedBookings(BOTH);
    const base = "https://meet.thethread.app/someone-in-meet";
    expect(meetMoveTarget("/someone", "?a=1", null)).toBe(`${base}?a=1`);
    expect(meetMoveTarget("/someone/their-type", "?a=1", null)).toBe(base);
    expect(meetMoveTarget(`/someone/their-type/confirmed/${OTHER_BOOKING}`, "", map)).toBe(
      `${base}/their-type/confirmed/${OTHER_MEET_ID}`,
    );
    expect(meetMoveTarget(`/someone/their-type/confirmed/${OTHER_BOOKING}/cancel`, "", map)).toBe(
      `${base}/their-type/cancel/${OTHER_MEET_ID}`,
    );
    expect(meetMoveTarget("/someone/their-type/confirmed/unknown", "", map)).toBe(base);
  });
  it("a booking of another host is not followed through this host's links", () => {
    vi.stubEnv("MEET_MOVE_HOSTS", HOSTS(true, false));
    vi.stubEnv("MEET_MOVE_LIVE", "1");
    const map = parseMovedBookings(BOTH);
    expect(meetMoveTarget(`/someone/their-type/confirmed/${SUITE_ID}`, "", map)).toBe(
      "https://meet.thethread.app/someone-in-meet/their-type",
    );
    expect(meetMoveTarget(`/tahirih-michot/some-type/confirmed/${OTHER_BOOKING}`, "", map)).toBe(
      "https://meet.thethread.app/tahirih-michot/some-type",
    );
  });
  it("an entry for the first host's slug replaces MEET_MOVE_LIVE / MEET_MOVE_MEET_SLUG", () => {
    vi.stubEnv("MEET_MOVE_LIVE", "1");
    vi.stubEnv(
      "MEET_MOVE_HOSTS",
      JSON.stringify({ "tahirih-michot": { hostId: FIRST_HOST_ID, meetSlug: "elsewhere", live: false } }),
    );
    expect(isMeetMovePath("/tahirih-michot")).toBe(false);
    expect(meetMoveHostById(FIRST_HOST_ID)).toMatchObject({ meetSlug: "elsewhere", live: false });
  });
});
