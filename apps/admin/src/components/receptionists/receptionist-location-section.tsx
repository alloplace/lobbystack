"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  checkReceptionistLocation,
  intlLocale,
  isEmptyLocation,
  listingAddressIssue,
  RECEPTIONIST_LOCATION_LIMITS,
  regionCodesFor,
  type ListingStandardStatus,
  type LivingAreaUnits,
  type ReceptionistListingDetails,
  type ReceptionistLocationFields,
  type ReceptionistLocationIssueCode,
} from "@lobbystack/shared";

import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/locale";
import { getPhoneCountryOptions } from "@/lib/phone";

// The Location section of the receptionist dialog: where the receptionist is,
// as a listing writes an address, and "About this location", which its chats
// and calls read before anything else. Left empty, the receptionist gives the
// business page's address while that page is published. The section checks
// what the server checks (checkReceptionistLocation in @lobbystack/shared),
// so a mistake is marked on its field before anything is sent.
//
// Where receptionists are listings (receptionistsAreListings), the same
// section is Listing address and About this listing, required: a listing
// never gives the business page's address, so it needs its own.

/** A receptionist's location as GET /api/receptionists gives it. */
export type ReceptionistLocationRow = ReceptionistLocationFields & { updatedAt: string };

/** The section's fields as typed: every one a string, empty when left out. */
export type LocationFormValues = { [Field in keyof ReceptionistLocationFields]: string };

type TextField = Exclude<keyof LocationFormValues, "countryCode" | "stateOrProvince" | "summary" | keyof ReceptionistListingDetails>;

/** A number as the form holds it: empty for none. */
const numberText = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

/** A typed number, or null when left empty. */
function numberOrNull(value: string): number | null {
  const typed = value.trim();
  return typed ? Number(typed) : null;
}

/** The section for a receptionist's location, or empty in the business page's country. */
export function locationFormFrom(location: ReceptionistLocationRow | null | undefined, defaultCountry: string | null): LocationFormValues {
  return {
    unitNumber: location?.unitNumber ?? "",
    streetNumber: location?.streetNumber ?? "",
    streetName: location?.streetName ?? "",
    city: location?.city ?? "",
    stateOrProvince: location?.stateOrProvince ?? "",
    postalCode: location?.postalCode ?? "",
    countryCode: location?.countryCode ?? defaultCountry ?? "",
    summary: location?.summary ?? "",
    listPrice: numberText(location?.listPrice),
    listPriceCurrency: location?.listPriceCurrency ?? "",
    standardStatus: location?.standardStatus ?? "",
    bedroomsTotal: numberText(location?.bedroomsTotal),
    bathroomsTotalInteger: numberText(location?.bathroomsTotalInteger),
    livingArea: numberText(location?.livingArea),
    livingAreaUnits: location?.livingAreaUnits ?? "",
    yearBuilt: numberText(location?.yearBuilt),
    listingId: location?.listingId ?? "",
  };
}

/** The section as the server takes it: each field trimmed, empty as null, and null for a section that says nothing. */
export function locationPayload(form: LocationFormValues): ReceptionistLocationFields | null {
  const text = (value: string) => value.trim() || null;
  const fields = {
    unitNumber: text(form.unitNumber),
    streetNumber: text(form.streetNumber),
    streetName: text(form.streetName),
    city: text(form.city),
    stateOrProvince: text(form.stateOrProvince),
    postalCode: text(form.postalCode),
    countryCode: form.countryCode.trim().toUpperCase(),
    summary: form.summary.trim() || null,
    listPrice: numberOrNull(form.listPrice),
    listPriceCurrency: text(form.listPriceCurrency)?.toUpperCase() ?? null,
    standardStatus: (text(form.standardStatus) as ListingStandardStatus | null),
    bedroomsTotal: numberOrNull(form.bedroomsTotal),
    bathroomsTotalInteger: numberOrNull(form.bathroomsTotalInteger),
    livingArea: numberOrNull(form.livingArea),
    livingAreaUnits: (text(form.livingAreaUnits) as LivingAreaUnits | null),
    yearBuilt: numberOrNull(form.yearBuilt),
    listingId: text(form.listingId),
  };
  return isEmptyLocation(fields) ? null : fields;
}

/** What keeps the section from being saved, by field: the server's checks but the summary's token count, which it alone makes; on a listing, no address. */
export function locationFormIssues(form: LocationFormValues, options: { listings?: boolean } = {}): Partial<Record<keyof LocationFormValues, ReceptionistLocationIssueCode>> {
  const location = locationPayload(form);
  if (!location) {
    const listing = options.listings ? listingAddressIssue(null) : null;
    return listing ? { [listing.field]: listing.code } : {};
  }
  const issues: Partial<Record<keyof LocationFormValues, ReceptionistLocationIssueCode>> = {};
  for (const issue of checkReceptionistLocation(location).issues) issues[issue.field] ??= issue.code;
  return issues;
}

/** Whether two locations say the same, so an unchanged section sends nothing. */
export function sameLocation(left: ReceptionistLocationFields | null | undefined, right: ReceptionistLocationFields | null | undefined): boolean {
  if (!left || !right) return !left && !right;
  return (Object.keys(right) as Array<keyof ReceptionistLocationFields>).every((field) => (left[field] ?? null) === (right[field] ?? null));
}

type Props = {
  value: LocationFormValues;
  onChange: (value: LocationFormValues) => void;
  /** Mark the fields' issues: after the first Save. */
  showIssues: boolean;
  /** When the location was last saved; none for a receptionist without one. */
  updatedAt?: string | null | undefined;
  /** A field the server refused on the last save, marked like the dialog's own checks. */
  refusal?: { field: keyof LocationFormValues; code: ReceptionistLocationIssueCode } | null | undefined;
  /** Where receptionists are listings: the section's listing words, and an address required. */
  listings?: boolean | undefined;
  /** The name of another receptionist that isn't archived at the address typed, which a warning names; saving still works. */
  duplicateOf?: string | null | undefined;
};

export function ReceptionistLocationSection({ value, onChange, showIssues, updatedAt, refusal, listings = false, duplicateOf }: Props) {
  const { i18n, t } = useTranslation("receptionists");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const countries = useMemo(() => getPhoneCountryOptions(locale), [locale]);
  const regions = regionCodesFor(value.countryCode);
  const issues = showIssues ? locationFormIssues(value, { listings }) : {};
  if (refusal) issues[refusal.field] ??= refusal.code;
  const number = (count: number) => new Intl.NumberFormat(intlLocale(locale)).format(count);
  const change = (field: keyof LocationFormValues, next: string) => onChange({ ...value, [field]: next });
  const issueMessage = (field: keyof LocationFormValues): string | null => {
    const code = issues[field];
    if (!code) return null;
    if (code === "region") return t(value.countryCode === "US" ? "editor.locationIssues.state" : "editor.locationIssues.province");
    if (code === "postal_code") return t(value.countryCode === "US" ? "editor.locationIssues.zipCode" : "editor.locationIssues.postalCode");
    return t(`editor.locationIssues.${code === "street_parts" ? "streetParts" : code === "summary_tokens" ? "summaryTokens" : code === "listing_address" ? "listingAddress" : code}`);
  };
  const id = (field: keyof LocationFormValues) => `receptionist-location-${field}`;
  const errorOf = (field: keyof LocationFormValues) => {
    const message = issueMessage(field);
    return message ? <FieldError id={`${id(field)}-error`}>{message}</FieldError> : null;
  };
  const textField = (field: TextField, maxLength: number, className: string, autoComplete?: string) => {
    const invalid = issueMessage(field) ? true : undefined;
    return (
      <Field className={className} data-invalid={invalid}>
        <FieldLabel htmlFor={id(field)}>{t(`editor.location.${field}`)}</FieldLabel>
        <Input id={id(field)} autoComplete={autoComplete} maxLength={maxLength} value={value[field]} onChange={(event) => change(field, event.target.value)} aria-invalid={invalid} aria-describedby={invalid ? `${id(field)}-error` : undefined} />
        {errorOf(field)}
      </Field>
    );
  };
  const regionInvalid = issueMessage("stateOrProvince") ? true : undefined;
  const countryInvalid = issueMessage("countryCode") ? true : undefined;
  const summaryInvalid = issueMessage("summary") ? true : undefined;

  return (
    <FieldSet className="gap-3">
      <FieldLegend variant="label" className="mb-0">{t(listings ? "editor.location.listingTitle" : "editor.location.title")} <span className="font-normal text-muted-foreground">{t(listings ? "editor.required" : "editor.optional")}</span></FieldLegend>
      <FieldDescription>{t(listings ? "editor.location.listingHint" : "editor.location.hint")}</FieldDescription>
      <div className="grid gap-4 sm:grid-cols-4">
        {textField("unitNumber", RECEPTIONIST_LOCATION_LIMITS.unitNumber, "sm:col-span-1")}
        {textField("streetNumber", RECEPTIONIST_LOCATION_LIMITS.streetNumber, "sm:col-span-1")}
        {textField("streetName", RECEPTIONIST_LOCATION_LIMITS.streetName, "sm:col-span-2", "address-line1")}
        {textField("city", RECEPTIONIST_LOCATION_LIMITS.city, "sm:col-span-2", "address-level2")}
        <Field className="sm:col-span-1" data-invalid={regionInvalid}>
          <FieldLabel htmlFor={id("stateOrProvince")}>{t("editor.location.stateOrProvince")}</FieldLabel>
          {regions ? (
            <NativeSelect id={id("stateOrProvince")} className="w-full" value={value.stateOrProvince} onChange={(event) => change("stateOrProvince", event.target.value)} aria-invalid={regionInvalid} aria-describedby={regionInvalid ? `${id("stateOrProvince")}-error` : undefined}>
              <NativeSelectOption value="">—</NativeSelectOption>
              {regions.map((code) => <NativeSelectOption key={code} value={code}>{code}</NativeSelectOption>)}
            </NativeSelect>
          ) : (
            <Input id={id("stateOrProvince")} autoComplete="address-level1" maxLength={RECEPTIONIST_LOCATION_LIMITS.stateOrProvince} value={value.stateOrProvince} onChange={(event) => change("stateOrProvince", event.target.value)} aria-invalid={regionInvalid} aria-describedby={regionInvalid ? `${id("stateOrProvince")}-error` : undefined} />
          )}
          {errorOf("stateOrProvince")}
        </Field>
        {textField("postalCode", RECEPTIONIST_LOCATION_LIMITS.postalCode, "sm:col-span-1", "postal-code")}
        <Field className="sm:col-span-2" data-invalid={countryInvalid}>
          <FieldLabel htmlFor={id("countryCode")}>{t("editor.location.countryCode")}</FieldLabel>
          <NativeSelect
            id={id("countryCode")}
            className="w-full"
            value={value.countryCode}
            // A province from the old country's list can't stay.
            onChange={(event) => {
              const countryCode = event.target.value;
              const nextRegions = regionCodesFor(countryCode);
              const keep = !value.stateOrProvince || (nextRegions ? nextRegions.includes(value.stateOrProvince) : !regions);
              onChange({ ...value, countryCode, stateOrProvince: keep ? value.stateOrProvince : "" });
            }}
            aria-invalid={countryInvalid}
            aria-describedby={countryInvalid ? `${id("countryCode")}-error` : undefined}
          >
            <NativeSelectOption value="">{t("editor.location.noCountry")}</NativeSelectOption>
            {countries.map((country) => <NativeSelectOption key={country.code} value={country.code}>{country.label}</NativeSelectOption>)}
          </NativeSelect>
          {errorOf("countryCode")}
        </Field>
        {duplicateOf ? <p role="status" className="text-sm text-amber-700 sm:col-span-4 dark:text-amber-400">{t("editor.location.duplicate", { name: duplicateOf })}</p> : null}
        <Field className="sm:col-span-4" data-invalid={summaryInvalid}>
          <FieldLabel htmlFor={id("summary")}>{t(listings ? "editor.location.listingSummary" : "editor.location.summary")}</FieldLabel>
          <FieldDescription>{t("editor.location.summaryHint")}</FieldDescription>
          <Textarea id={id("summary")} className="min-h-24" maxLength={RECEPTIONIST_LOCATION_LIMITS.summary} value={value.summary} onChange={(event) => change("summary", event.target.value)} aria-invalid={summaryInvalid} aria-describedby={summaryInvalid ? `${id("summary")}-error` : undefined} />
          <FieldDescription>
            {t("editor.location.summaryCount", { used: number(value.summary.length), max: number(RECEPTIONIST_LOCATION_LIMITS.summary) })}
            {updatedAt ? <> · {t("editor.location.updated", { date: formatDateTime(updatedAt, locale, { dateStyle: "medium", timeStyle: "short" }) })}</> : null}
          </FieldDescription>
          {errorOf("summary")}
        </Field>
      </div>
    </FieldSet>
  );
}
