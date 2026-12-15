import { LiveUsageSurface } from "@/components/live-usage-surface";
import { packagesEnabled } from "@/lib/packages-setting";

export const dynamic = "force-dynamic";

/** Billing's allowances, and the month's info package emails where PACKAGES_ENABLED is on. */
export default function SettingsUsagePage() {
  return <LiveUsageSurface packages={packagesEnabled()} />;
}
