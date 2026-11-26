import { afterEach, describe, expect, it, vi } from "vitest";
import { meetMoveTarget, movedToMeetResponse, parseMovedBookings, isMeetMovePath } from "./meet-move";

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
    expect(m.get(SUITE_ID)).toEqual({ meetId: MEET_ID, mtSlug: "some-type" });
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
