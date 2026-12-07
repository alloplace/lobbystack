import { LiveIntegrationsSurface } from "@/components/live-integrations-surface";
import { googleCalendarConfigured } from "@/lib/google-calendar-config";

// The Google variables are read when the page is asked for, never when the image is built.
export const dynamic = "force-dynamic";

export default function IntegrationsPage() {
  // Without GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI the page offers no way to connect Google Calendar.
  return <LiveIntegrationsSurface googleCalendar={googleCalendarConfigured()} />;
}
