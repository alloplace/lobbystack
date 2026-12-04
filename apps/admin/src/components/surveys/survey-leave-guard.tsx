"use client";

import type Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";

// The survey editor's own links lead away from what may not be saved yet: the
// way back to the list, and the one that adds a receptionist. With unsaved
// changes they ask first, in the dashboard's own dialog. The browser asks on
// a reload or a closed tab (use-survey-editor.ts). The sidebar's links don't
// ask, as on the dashboard's other screens.

/** What a link takes as onNavigate. */
export type LeaveHandler = NonNullable<ComponentProps<typeof Link>["onNavigate"]>;

export type SurveyLeaveGuard = {
  /** What a link to `href` passes as onNavigate: nothing while there is nothing to lose. */
  guard: (href: string) => LeaveHandler | undefined;
  /** The question itself, drawn once in the editor. */
  dialog: ReactNode;
};

export function useSurveyLeaveGuard(dirty: boolean): SurveyLeaveGuard {
  const { t } = useTranslation("surveys");
  const router = useRouter();
  // The dialog keeps where it was going while it closes.
  const [leaving, setLeaving] = useState<{ href: string; open: boolean } | null>(null);
  return {
    guard: (href) => (dirty ? (event) => { event.preventDefault(); setLeaving({ href, open: true }); } : undefined),
    dialog: (
      <ConfirmActionDialog
        cancelLabel={t("leave.stay")}
        confirmLabel={t("leave.confirm")}
        confirmVariant="destructive"
        description={t("leave.description")}
        onConfirm={() => { if (leaving) router.push(leaving.href); }}
        onOpenChange={(open) => { if (!open) setLeaving((current) => (current ? { ...current, open: false } : null)); }}
        open={leaving?.open ?? false}
        title={t("leave.title")}
      />
    ),
  };
}
