"use client";

import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";

import { NestedPageSurfaceProvider } from "@/components/page-surface";
import { PageHeader } from "@/components/page-header";

export function AgentShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useTranslation("agent");
  const section = pathname.includes("/receptionists") ? "receptionists" : pathname.includes("/knowledge") ? "knowledge" : pathname.includes("/questions") ? "questions" : pathname.includes("/services") ? "services" : pathname.includes("/rules") ? "rules" : pathname.includes("/surveys") ? "surveys" : pathname.includes("/packages") ? "packages" : "basicSettings";
  return (
    <section className="flex flex-1 flex-col gap-6">
      <PageHeader description={t(`sections.${section}.description`)} title={t(`sections.${section}.title`)} />
      <div className="w-full"><NestedPageSurfaceProvider>{children}</NestedPageSurfaceProvider></div>
    </section>
  );
}
