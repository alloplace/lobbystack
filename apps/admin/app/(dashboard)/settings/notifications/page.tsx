import { LiveNotificationSettingsSurface } from "@/components/live-notification-settings-surface";
import { packagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

/** The person's own alerts; the info package row shows only where PACKAGES_ENABLED is on. */
export default function NotificationsPage() { return <LiveNotificationSettingsSurface packages={packagesEnabled()} />; }
