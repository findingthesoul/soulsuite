import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import { isMeetMovePath, meetMoveTarget } from "@/lib/meet-move";

// Refreshes the Supabase auth cookie on auth-required requests. We skip the network call
// for public paths (booking flow, poll voting, invite landing, .ics feeds) because each
// `getUser()` is a JWT verify + occasional refresh network hop to Supabase, and the public
// pages don't read the user from cookies anyway. Saves ~50–200 ms on every public hit.

const AUTH_REQUIRED_PREFIXES: readonly string[] = [
  "/dashboard",
  "/settings",
  "/onboarding",
  "/auth",
  "/request-access",
  "/api/settings",
  "/api/projects",
  "/api/meeting-types",
];

function needsSession(pathname: string): boolean {
  return AUTH_REQUIRED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function middleware(request: NextRequest) {
  // One host's scheduling moved to Meet (src/lib/meet-move.ts). Only when MEET_MOVE_LIVE=1,
  // and only for paths under that host's slug — every other host and team page is untouched.
  // 307 (temporary) while the move is new, so it can still be undone.
  if (isMeetMovePath(request.nextUrl.pathname)) {
    const segments = request.nextUrl.pathname.split("/").filter(Boolean).length;
    if (segments <= 2) {
      return NextResponse.redirect(meetMoveTarget(request.nextUrl.pathname, request.nextUrl.search, null), 307);
    }
    // A booking link needs the booking map, which is read in a Node route handler (it is too
    // large for an edge environment variable). Rewrite there; it answers with the 307.
    const url = request.nextUrl.clone();
    url.pathname = "/api/meet-move/go";
    url.search = "";
    const headers = new Headers(request.headers);
    headers.set("x-meet-move-path", request.nextUrl.pathname);
    return NextResponse.rewrite(url, { request: { headers } });
  }

  let response = NextResponse.next({ request });

  if (!needsSession(request.nextUrl.pathname)) {
    return response;
  }

  const supabase = createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
