import { type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/middleware";

export async function middleware(request: NextRequest) {
  return await createClient(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - the service worker and the scripts it loads, which the browser fetches without a login
     * - api/cron/reminders, which authenticates with CRON_SECRET instead of a session
     * Feel free to modify this pattern to include more paths.
     */
    "/((?!_next/static|_next/image|favicon.ico|sw.js|push-sw.js$|swe-worker-.*|workbox-.*|manifest.json|api/cron/reminders$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
