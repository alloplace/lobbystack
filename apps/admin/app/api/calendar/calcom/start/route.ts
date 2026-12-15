import { calendarOAuthStart } from "@/lib/calendar-oauth-routes";
import { calcomRoutes } from "@/lib/scheduler-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = calendarOAuthStart(calcomRoutes);
