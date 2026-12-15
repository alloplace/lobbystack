"use client";

import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { INFO_PACKAGE_LINK_DAYS_MAX } from "@lobbystack/shared";

import { TEXT_VARIABLES } from "./package-errors";
import { draftIssues, draftProblems, ISSUE_FIELDS, PACKAGE_FIELDS, type PackageField, type PackageMarks } from "./package-issues";
import type { PackageDetail, PackageSettings } from "./package-queries";

type MarkDraft = Parameters<typeof draftIssues>[0] & Parameters<typeof draftProblems>[0];

/**
 * The package editor's red marks
 * (docs/features/info-packages.md#know-what-keeps-a-package-from-sending): what
 * keeps the draft from being sent, what a save would be refused for, and the
 * field a refused save named, with the ids that tie each field to its message
 * and the moves that bring a field, or the list at the top, into view. None
 * shows when the editor opens: a click of Save, Switch on or Send a test
 * shows them, and from then on they follow what is typed, until a save leaves
 * nothing to fix. The checks behind the buttons read `issues` and `problems`
 * either way.
 */
export function usePackageMarks(draft: MarkDraft | undefined, saved: PackageDetail | undefined, settings: PackageSettings | undefined) {
  const { t } = useTranslation("packages");
  const [refused, setRefused] = useState<{ field: PackageField; message: string } | null>(null);
  const [shown, setShown] = useState(false);
  const issuesRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const fieldId = (field: PackageField) => `${base}-${field}`;
  const open = Boolean(draft && saved && saved.status !== "archived");
  const issues = open ? draftIssues(draft!, settings, saved!.issues) : [];
  const problems = open ? draftProblems(draft!) : {};
  // The server's words for a refused save first, then what a save would be refused for, then what keeps the package from being sent.
  const markOf = (field: PackageField): string | undefined => {
    if (!open) return undefined;
    if (refused?.field === field) return refused.message;
    if (!shown) return undefined;
    const problem = problems[field];
    if (problem) return t(problem, { max: INFO_PACKAGE_LINK_DAYS_MAX, ...TEXT_VARIABLES });
    const issue = issues.find((one) => ISSUE_FIELDS[one] === field);
    return issue ? t(`issues.${issue}`) : undefined;
  };
  const marks = Object.fromEntries(PACKAGE_FIELDS.map((field) => [field, markOf(field)])) as PackageMarks;

  /** Brings a field into view and puts the cursor in what is marked in it, else its first input or button. */
  const focusField = (field: PackageField) => {
    const element = document.getElementById(fieldId(field));
    if (!element) return;
    const target = element.matches("input, textarea, button") ? element : element.querySelector<HTMLElement>("[aria-invalid=true]") ?? element.querySelector<HTMLElement>("input:not([type=file]), textarea, button");
    element.scrollIntoView?.({ block: "center" });
    target?.focus({ preventScroll: true });
  };
  return {
    issues,
    problems,
    marks,
    /** Whether the red marks and the list at the top show yet. */
    shown,
    fieldId,
    focusField,
    issuesRef,
    /** Shows the marks, as a click of Save does, and takes the cursor to a field once they have rendered. */
    reveal: (field?: PackageField) => { setShown(true); if (field) setTimeout(() => focusField(field), 0); },
    /** Shows the list of what the package lacks, with the marks, and brings it into view once it has rendered. */
    showIssues: () => {
      setShown(true);
      setTimeout(() => {
        issuesRef.current?.scrollIntoView?.({ block: "center" });
        issuesRef.current?.focus({ preventScroll: true });
      }, 0);
    },
    /** Marks the field a refused save named, with the server's words, and takes the cursor there. */
    refuse: (field: PackageField, message: string) => { setRefused({ field, message }); setTimeout(() => focusField(field), 0); },
    /** A save went through: nothing it named is wrong any more, and when it left nothing to fix, the marks wait for the next click. */
    clearAfterSave: (nothingLeft: boolean) => { setRefused(null); if (nothingLeft) setShown(false); },
    /** A change in these fields takes away the mark a refused save left on them. */
    touch: (fields: PackageField[]) => setRefused((current) => (current && fields.includes(current.field) ? null : current)),
  };
}
