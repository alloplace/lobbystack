"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { INFO_PACKAGE_BODY_MAX_LENGTH, INFO_PACKAGE_SUBJECT_MAX_LENGTH, interfaceLocales, type InterfaceLocale } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { intlLocale } from "@/lib/locale";
import { translationProblems } from "./package-issues";

// The email's subject and text in other languages, in a package's editor
// (docs/features/info-packages.md#the-text-in-other-languages): a block for
// each language added, among the four the email's own words come in. A
// person whose language has its own text gets it; everyone else gets the
// main text. Once the editor marks the field (invalid, after a click of
// Save), a subject or text the server would refuse (a text without a subject,
// a variable it doesn't know) is marked in red, and describedBy names the
// message the editor shows under the field.

export type DraftTranslation = { locale: InterfaceLocale; subject: string; body: string };

/** A language's name in the dashboard's language, such as "French". */
export function languageName(locale: InterfaceLocale, dashboardLocale: string): string {
  try {
    return new Intl.DisplayNames([intlLocale(dashboardLocale)], { type: "language" }).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

type Props = { translations: DraftTranslation[]; onChange: (next: DraftTranslation[]) => void; disabled: boolean; invalid?: boolean; describedBy?: string | undefined };

const NOTHING_WRONG = { subject: false, body: false };

export function PackageTranslationsField({ translations, onChange, disabled, invalid = false, describedBy }: Props) {
  const { i18n, t } = useTranslation("packages");
  const id = useId();
  const dashboardLocale = i18n.resolvedLanguage ?? i18n.language;
  const missing = interfaceLocales.filter((locale) => !translations.some((entry) => entry.locale === locale));
  const change = (locale: InterfaceLocale, next: Partial<DraftTranslation>) => onChange(translations.map((entry) => (entry.locale === locale ? { ...entry, ...next } : entry)));
  return (
    <div className="grid gap-4" data-testid="package-translations">
      <div className="grid gap-1">
        <p className="text-sm font-medium">{t("editor.otherLanguages")}</p>
        <p className="text-sm text-muted-foreground">{t("editor.otherLanguagesHint")}</p>
      </div>
      {translations.map((entry) => {
        const language = languageName(entry.locale, dashboardLocale);
        const wrong = invalid ? translationProblems(entry) : NOTHING_WRONG;
        return (
          <div aria-label={language} className="grid gap-3 rounded-xl border p-4" key={entry.locale} role="group">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">{language}</p>
              {disabled ? null : <Button aria-label={t("editor.removeLanguage", { language })} onClick={() => onChange(translations.filter((other) => other.locale !== entry.locale))} size="icon-sm" type="button" variant="ghost"><Trash2 /></Button>}
            </div>
            <Field data-invalid={wrong.subject || undefined}>
              <FieldLabel htmlFor={`${id}-${entry.locale}-subject`}>{t("editor.languageSubject", { language })}</FieldLabel>
              <Input aria-describedby={wrong.subject ? describedBy : undefined} aria-invalid={wrong.subject || undefined} disabled={disabled} id={`${id}-${entry.locale}-subject`} lang={intlLocale(entry.locale)} maxLength={INFO_PACKAGE_SUBJECT_MAX_LENGTH} onChange={(event) => change(entry.locale, { subject: event.target.value })} value={entry.subject} />
            </Field>
            <Field data-invalid={wrong.body || undefined}>
              <FieldLabel htmlFor={`${id}-${entry.locale}-body`}>{t("editor.languageBody", { language })}</FieldLabel>
              <Textarea aria-describedby={wrong.body ? describedBy : undefined} aria-invalid={wrong.body || undefined} disabled={disabled} id={`${id}-${entry.locale}-body`} lang={intlLocale(entry.locale)} maxLength={INFO_PACKAGE_BODY_MAX_LENGTH} onChange={(event) => change(entry.locale, { body: event.target.value })} rows={5} value={entry.body} />
            </Field>
          </div>
        );
      })}
      {disabled || !missing.length ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button className="justify-self-start" size="sm" type="button" variant="outline"><Plus data-icon="inline-start" />{t("editor.addLanguage")}</Button>} />
          <DropdownMenuContent align="start" className="w-fit min-w-44 p-1">
            {missing.map((locale) => <DropdownMenuItem key={locale} onClick={() => onChange([...translations, { locale, subject: "", body: "" }])}>{languageName(locale, dashboardLocale)}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
