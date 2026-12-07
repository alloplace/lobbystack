import { notFound } from "next/navigation";

import { packagesEnabled } from "@/lib/packages-setting";

// The Autoresponders page, a package's editor and the Sent log answer "not
// found" while PACKAGES_ENABLED is off, as the sidebar then has no
// Autoresponders link (docs/features/info-packages.md#switch-info-packages-on).
export default function AgentPackagesLayout({ children }: { children: React.ReactNode }) {
  if (!packagesEnabled()) notFound();
  return children;
}
