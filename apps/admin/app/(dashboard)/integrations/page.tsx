import { LiveIntegrationsSurface } from "@/components/live-integrations-surface";
import { calendarIntegrationConfigured } from "@/lib/calendar-integration-config";
import { googleCalendarConfigured } from "@/lib/google-calendar-config";

// The calendar variables are read when the page is asked for, never when the image is built.
export const dynamic = "force-dynamic";

export default function IntegrationsPage() {
  // Each calendar is offered only with all its variables: Google Calendar with GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and
  // GOOGLE_REDIRECT_URI, Outlook with MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET and MICROSOFT_REDIRECT_URI, and Cal.com
  // and Calendly with their own three (CALCOM_ and CALENDLY_ CLIENT_ID, CLIENT_SECRET and REDIRECT_URI).
  return <LiveIntegrationsSurface googleCalendar={googleCalendarConfigured()} outlookCalendar={calendarIntegrationConfigured("microsoft")} calcom={calendarIntegrationConfigured("calcom")} calendly={calendarIntegrationConfigured("calendly")} />;
}
