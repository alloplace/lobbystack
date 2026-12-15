import { calendarOAuthConnect } from "@/lib/calendar-oauth-routes";
import { microsoftCalendarRoutes } from "@/lib/microsoft-calendar-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Opens the link POST /v1/calendars/microsoft/connect returns (see calendarOAuthConnect).
export const GET = calendarOAuthConnect(microsoftCalendarRoutes);
