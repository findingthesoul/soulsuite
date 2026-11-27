"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { MeetMoveCounts } from "@/lib/meet-move";

// Shown on the dashboard of a host whose scheduling moves to Meet (src/lib/meet-move.ts).
// Before approval it explains the move and asks; after approval it shrinks to one line; once
// the move is live it points to Meet. A history-only move (the host already schedules in Meet;
// only the past comes over, the Suite meeting types arrive archived) has its own wording.

const DISMISS_KEY = "meet-move-panel-dismissed";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function MeetMovePanel({
  counts,
  approvedAt,
  live,
  historyOnly = false,
  meetUrl,
}: {
  counts: MeetMoveCounts;
  approvedAt: string | null;
  live: boolean;
  historyOnly?: boolean;
  meetUrl: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") setDismissed(true);
    } catch {
      /* storage unavailable: show the panel */
    }
  }, []);

  if (live) {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <span>Your scheduling now lives in Meet.</span>
          <a href={meetUrl} className="inline-flex items-center gap-1 font-medium underline underline-offset-4">
            Open Meet <ArrowRight className="h-4 w-4" />
          </a>
        </div>
      </Card>
    );
  }

  if (approvedAt) {
    const date = new Date(approvedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
    return (
      <Card>
        <div className="p-4 text-sm">Approved on {date}. Your scheduling moves to Meet.</div>
      </Card>
    );
  }

  if (dismissed) return null;

  function approve() {
    setError(null);
    startTransition(async () => {
      const res = await fetch("/api/settings/meet-move", { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Could not save your approval. Please try again.");
        return;
      }
      router.refresh();
    });
  }

  function notNow() {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* fine: it only hides for now */
    }
    setDismissed(true);
  }

  const actions = (
    <>
      {error && <p className="text-destructive">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <Button onClick={approve} disabled={pending}>
          {pending ? "Saving…" : "Approve"}
        </Button>
        <Button variant="secondary" onClick={notNow} disabled={pending}>
          Not now
        </Button>
      </div>
    </>
  );

  if (historyOnly) {
    return (
      <Card>
        <div className="space-y-4 p-5 text-sm">
          <div className="space-y-1">
            <h2 className="text-base font-semibold tracking-tight">Your Soul Suite history is moving to Meet</h2>
            <p className="text-muted-foreground">
              You already schedule in Meet, in The Fibre. Your past in Soul Suite joins it there. Nothing moves until
              you approve.
            </p>
          </div>

          <div className="space-y-1">
            <h3 className="font-medium">What moves to Meet</h3>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
              <li>
                Your {plural(counts.bookings, "booking", "bookings")}, with their times, payment status and the answers
                to your questions.
              </li>
              <li>
                Your {plural(counts.meetingTypes, "meeting type", "meeting types")}, as archived meeting types in Meet:
                they keep their settings and price so the bookings have a home, and nobody can book them. Your meeting
                types in Meet stay exactly as they are.
              </li>
              <li>The {plural(counts.people, "person", "people")} you have met, as contacts in The Fibre.</li>
            </ul>
          </div>

          <div className="space-y-1">
            <h3 className="font-medium">What stays in Soul Suite</h3>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
              {counts.teamMeetingTypes > 0 && (
                <li>
                  The {plural(counts.teamMeetingTypes, "team meeting type", "team meeting types")} you share with
                  others, and their bookings. They belong to the team.
                </li>
              )}
              <li>When each booking was approved, invoice numbers, and a few settings that only Soul Suite has.</li>
            </ul>
          </div>

          <div className="space-y-1">
            <h3 className="font-medium">What changes</h3>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
              <li>Your old Soul Suite links forward to your page in Meet; a link to a booking opens it in Meet.</li>
              <li>Soul Suite stops taking bookings for you.</li>
              <li>Nothing is charged, refunded or invoiced again, and nobody gets an email because of the move.</li>
            </ul>
          </div>

          {actions}
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="space-y-4 p-5 text-sm">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight">Your scheduling is moving to Meet</h2>
          <p className="text-muted-foreground">
            Meet, in The Fibre, takes over your bookings from Soul Suite. Nothing moves until you approve.
          </p>
        </div>

        <div className="space-y-1">
          <h3 className="font-medium">What moves to Meet</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            <li>Your {plural(counts.meetingTypes, "meeting type", "meeting types")}, with their settings, hours and approval choice.</li>
            <li>
              Your {plural(counts.bookings, "booking", "bookings")}, of which {counts.upcoming} still to come, with their
              times and room link.
            </li>
            <li>The {plural(counts.people, "person", "people")} you have met, as contacts in The Fibre.</li>
          </ul>
        </div>

        <div className="space-y-1">
          <h3 className="font-medium">What stays in Soul Suite</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            {counts.teamMeetingTypes > 0 && (
              <li>
                The {plural(counts.teamMeetingTypes, "team meeting type", "team meeting types")} you share with others,
                and their bookings. They belong to the team.
              </li>
            )}
            <li>When each booking was approved, and a few settings that only Soul Suite has.</li>
          </ul>
        </div>

        <div className="space-y-1">
          <h3 className="font-medium">What changes</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            <li>Your old Soul Suite links forward to the same pages in Meet.</li>
            <li>Soul Suite stops taking bookings for you. You manage everything in Meet.</li>
            <li>
              Meetings still to come keep their calendar event and Zoom room. Nobody gets an email because of the move.
            </li>
          </ul>
        </div>

        {actions}
      </div>
    </Card>
  );
}
