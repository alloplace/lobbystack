import { calendarOAuthCallback } from "@/lib/calendar-oauth-routes";
import { calendlyRoutes } from "@/lib/scheduler-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = calendarOAuthCallback(calendlyRoutes);
