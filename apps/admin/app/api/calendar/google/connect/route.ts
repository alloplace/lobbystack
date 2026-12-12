import { calendarOAuthConnect } from "@/lib/calendar-oauth-routes";
import { googleCalendarRoutes } from "@/lib/google-calendar-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Opens the link POST /v1/calendars/google/connect returns (see calendarOAuthConnect).
export const GET = calendarOAuthConnect(googleCalendarRoutes);
