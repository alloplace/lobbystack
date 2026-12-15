import { calendarOAuthCallback } from "@/lib/calendar-oauth-routes";
import { googleCalendarRoutes } from "@/lib/google-calendar-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = calendarOAuthCallback(googleCalendarRoutes);
