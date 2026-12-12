import { calendarOAuthCallback } from "@/lib/calendar-oauth-routes";
import { microsoftCalendarRoutes } from "@/lib/microsoft-calendar-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = calendarOAuthCallback(microsoftCalendarRoutes);
