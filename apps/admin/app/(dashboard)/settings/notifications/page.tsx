import { LiveNotificationSettingsSurface } from "@/components/live-notification-settings-surface";
import { packagesEnabled } from "@/lib/packages-setting";
import { textRepliesEnabled } from "@/lib/text-replies-setting";

export const dynamic = "force-dynamic";

/** The person's own alerts; the info package row shows only where PACKAGES_ENABLED is on, and the failed text reply's where AI_TEXT_REPLIES_ENABLED is. */
export default function NotificationsPage() { return <LiveNotificationSettingsSurface packages={packagesEnabled()} textReplies={textRepliesEnabled()} />; }
