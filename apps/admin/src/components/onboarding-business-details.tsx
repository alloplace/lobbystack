"use client";

import { MapPin, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DEFAULT_BUSINESS_COUNTRY, OWNER_NAME_MAX_LENGTH, PUBLIC_PROFILE_LIMITS, receptionistsAreListings, type BusinessDetails, type OnboardingAddress } from "@lobbystack/shared";

import type { RefusedBusinessDetail } from "@/lib/onboarding-errors";
import { getPhoneCountryOptions } from "@/lib/phone";
import { countryOfTimeZone } from "@/lib/time-zone-country";

import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "./ui/field";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

// The first step's details under the business name
// (docs/features/onboarding.md#name-the-business): the owner's name, the
// street, the postal code and the country. Every one may be left out, and the
// country starts as the one the browser's time zone is in, or Canada. Where
// receptionists are listings, the address is the first listing's, which buyers
// hear, so the step says so.

/** The details as saved, for the step to show again; null for a business still to be made. */
export type SavedBusinessDetails = { ownerName: string | null; address: OnboardingAddress };

const IDS = { ownerName: "onboarding-owner-name", line1: "onboarding-address-line1", postalCode: "onboarding-postal-code", countryCode: "onboarding-country" } as const;

type DetailsForm = { ownerName: string; line1: string; postalCode: string; countryCode: string };

/** Hydration resets a field, so keep what someone typed before the page finished loading. */
function typedBeforeHydration(id: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  return (document.getElementById(id) as HTMLInputElement | null)?.value || undefined;
}

/** The country the browser's time zone is in, when the list offers it, else Canada. */
function guessedCountry(offered: ReadonlySet<string>, timeZone: string | undefined = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const country = countryOfTimeZone(timeZone);
  return country && offered.has(country) ? country : DEFAULT_BUSINESS_COUNTRY;
}

/**
 * The form's state, the details as the routes take them, and the fields that
 * draw it. `details` holds every field, for a new business. `changes` is what
 * to send over an existing one: every field once the form shows its saved
 * details, and before that only the parts the owner changed, so fields left
 * empty never erase what was saved. Back after the business was made draws the
 * step as it was before (saved null); saved details that arrive later fill the
 * fields the owner hasn't touched.
 */
export function useBusinessDetails(saved: SavedBusinessDetails | null) {
  const { i18n } = useTranslation("onboarding");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const countries = useMemo(() => getPhoneCountryOptions(locale), [locale]);
  const [form, setForm] = useState<DetailsForm>(() => ({
    ownerName: typedBeforeHydration(IDS.ownerName) ?? saved?.ownerName ?? "",
    line1: typedBeforeHydration(IDS.line1) ?? saved?.address.line1 ?? "",
    postalCode: typedBeforeHydration(IDS.postalCode) ?? saved?.address.postalCode ?? "",
    // The server draws Canada; the browser's guess replaces it once the page has loaded.
    countryCode: saved?.address.countryCode ?? DEFAULT_BUSINESS_COUNTRY,
  }));
  // What was typed before the page finished loading counts as the owner's change.
  const [touched, setTouched] = useState<ReadonlySet<keyof DetailsForm>>(() => new Set((["ownerName", "line1", "postalCode"] as const).filter((key) => typedBeforeHydration(IDS[key]) !== undefined)));
  const [shown, setShown] = useState(saved !== null);
  const countryChosen = useRef(Boolean(saved?.address.countryCode));
  useEffect(() => {
    if (countryChosen.current) return;
    const guess = guessedCountry(new Set(countries.map((country) => country.code)));
    setForm((current) => ({ ...current, countryCode: guess }));
  }, [countries]);
  useEffect(() => {
    if (!saved || shown) return;
    setShown(true);
    if (saved.address.countryCode) countryChosen.current = true;
    setForm((current) => ({
      ownerName: touched.has("ownerName") ? current.ownerName : saved.ownerName ?? "",
      line1: touched.has("line1") ? current.line1 : saved.address.line1 ?? "",
      postalCode: touched.has("postalCode") ? current.postalCode : saved.address.postalCode ?? "",
      countryCode: touched.has("countryCode") ? current.countryCode : saved.address.countryCode ?? current.countryCode,
    }));
  }, [saved, shown, touched]);
  const update = (key: keyof DetailsForm, value: string) => {
    if (key === "countryCode") countryChosen.current = true;
    setTouched((current) => current.has(key) ? current : new Set(current).add(key));
    setForm((current) => ({ ...current, [key]: value }));
  };
  const ownerName = form.ownerName.trim() || null;
  const address = { line1: form.line1.trim() || null, postalCode: form.postalCode.trim() || null, countryCode: form.countryCode || null };
  const details: BusinessDetails = { ownerName, address };
  const addressTouched = touched.has("line1") || touched.has("postalCode") || touched.has("countryCode");
  const changes: BusinessDetails = shown ? details : { ...(touched.has("ownerName") ? { ownerName } : {}), ...(addressTouched ? { address } : {}) };
  return { form, update, countries, details, changes };
}

/**
 * The owner's name and the address, under the business name; `listings` is
 * the brand's setting unless a test sets it. A field the server refused
 * (`refused`) is marked, names the step's message (`errorId`) and takes the focus.
 */
export function BusinessDetailsFields({ details, listings = receptionistsAreListings(), refused, errorId }: { details: ReturnType<typeof useBusinessDetails>; listings?: boolean; refused?: RefusedBusinessDetail | undefined; errorId?: string }) {
  const { t } = useTranslation("onboarding");
  const { form, update, countries } = details;
  useEffect(() => {
    if (refused) document.getElementById(IDS[refused])?.focus();
  }, [refused]);
  const marked = (key: RefusedBusinessDetail) => (refused === key ? { "aria-invalid": true as const, ...(errorId ? { "aria-describedby": errorId } : {}) } : {});
  const icon = "pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground";
  return (
    <>
      <Field data-invalid={refused === "ownerName" || undefined}>
        <FieldLabel htmlFor={IDS.ownerName}>{t("businessName.ownerLabel")}</FieldLabel>
        <div className="relative">
          <UserRound aria-hidden="true" className={icon} />
          <Input autoComplete="name" className="h-11 pl-9" id={IDS.ownerName} maxLength={OWNER_NAME_MAX_LENGTH} onChange={(event) => update("ownerName", event.target.value)} type="text" value={form.ownerName} {...marked("ownerName")} />
        </div>
        <FieldDescription>{t("businessName.ownerHint")}</FieldDescription>
      </Field>
      <FieldSet className="gap-4">
        <FieldLegend className="mb-1" variant="label">{t(listings ? "businessName.listingAddressLegend" : "businessName.addressLegend")}</FieldLegend>
        <FieldDescription>{t(listings ? "businessName.listingAddressHint" : "businessName.addressHint")}</FieldDescription>
        <Field data-invalid={refused === "line1" || undefined}>
          <FieldLabel htmlFor={IDS.line1}>{t("businessName.streetLabel")}</FieldLabel>
          <div className="relative">
            <MapPin aria-hidden="true" className={icon} />
            <Input autoComplete="address-line1" className="h-11 pl-9" id={IDS.line1} maxLength={PUBLIC_PROFILE_LIMITS.addressLine} onChange={(event) => update("line1", event.target.value)} type="text" value={form.line1} {...marked("line1")} />
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={refused === "postalCode" || undefined}>
            <FieldLabel htmlFor={IDS.postalCode}>{t("businessName.postalCodeLabel")}</FieldLabel>
            <Input autoComplete="postal-code" className="h-11" id={IDS.postalCode} maxLength={PUBLIC_PROFILE_LIMITS.postalCode} onChange={(event) => update("postalCode", event.target.value)} type="text" value={form.postalCode} {...marked("postalCode")} />
          </Field>
          <Field>
            <FieldLabel htmlFor={IDS.countryCode}>{t("businessName.countryLabel")}</FieldLabel>
            <NativeSelect autoComplete="country" className="w-full [&_select]:h-11" id={IDS.countryCode} onChange={(event) => update("countryCode", event.target.value)} value={form.countryCode}>
              {countries.map((country) => <NativeSelectOption key={country.code} value={country.code}>{country.label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
      </FieldSet>
    </>
  );
}
