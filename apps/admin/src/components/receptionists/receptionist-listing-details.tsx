"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import {
  intlLocale,
  LISTING_DETAIL_FIELDS,
  LISTING_STANDARD_STATUSES,
  LIVING_AREA_UNITS,
  RECEPTIONIST_LISTING_LIMITS,
  receptionistLocationFields,
  type ListingStandardStatus,
  type LivingAreaUnits,
  type ReceptionistListingDetails,
} from "@lobbystack/shared";

import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

// The Listing details group of the receptionist dialog's Location section: a
// property listing's status, asking price, rooms, living area, year built and
// MLS® number, which its chats and calls give as typed (the Listing details
// line) and its page shows. Shown where receptionists are listings, and on
// other brands for a receptionist that already has details, which the v1 API
// can set. The price's currency and the area's units follow the location's
// country until one is chosen. Numbers are typed as text, with a decimal point
// and thousands set off by commas or spaces, such as 1,250,000: a number input
// would drop one it can't read and save no price without a word. One the form
// can't read is marked, and the rest are checked by the server's own rules,
// before anything is sent.

/** The details as the form holds them: each a string, a number as typed. */
export type ListingDetailsForm = { [Field in keyof ReceptionistListingDetails]: string };

const NUMBER_FIELDS = ["listPrice", "bedroomsTotal", "bathroomsTotalInteger", "livingArea", "yearBuilt"] as const;
type NumberField = (typeof NUMBER_FIELDS)[number];

// The currency listings use where the country has one people expect; elsewhere the owner chooses.
// The euro area as of 2026, when Bulgaria joined.
const EURO_COUNTRIES = ["AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];
const COUNTRY_CURRENCIES: Record<string, string> = {
  CA: "CAD", US: "USD", GB: "GBP", AU: "AUD", NZ: "NZD", MX: "MXN", CH: "CHF", RS: "RSD",
  ...Object.fromEntries(EURO_COUNTRIES.map((country) => [country, "EUR"])),
};
// Where listings measure in square feet.
const SQUARE_FEET_COUNTRIES = new Set(["CA", "US", "GB"]);

/** The asking price's currency a listing in this country starts with, or null where the owner chooses one. */
export function defaultListingCurrency(countryCode: string): string | null {
  return COUNTRY_CURRENCIES[countryCode.trim().toUpperCase()] ?? null;
}

/** The living area's units a listing in this country starts with. */
export function defaultAreaUnits(countryCode: string): LivingAreaUnits {
  return SQUARE_FEET_COUNTRIES.has(countryCode.trim().toUpperCase()) ? "square_feet" : "square_meters";
}

/** Whether a saved location has any of a listing's details. */
export function hasListingDetails(location: Partial<ReceptionistListingDetails> | null | undefined): boolean {
  return Boolean(location) && LISTING_DETAIL_FIELDS.some((field) => location![field] !== null && location![field] !== undefined);
}

const numberText = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

// Digits with a decimal point, or thousands set off by commas or by spaces, in groups of three.
const PLAIN_NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
const GROUPED_NUMBER = /^\d{1,3}(?:(?:,\d{3})+|(?:[ \u00A0\u202F]\d{3})+)(?:\.\d+)?$/;
// A point before exactly three digits, such as 250.000: thousands in Spanish, French or Serbian, a decimal in English.
const POINT_GROUPED = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

/** A typed number: null when left empty, NaN when it isn't one, such as 812,5 or 1,25,000, or may not be the one meant, such as 250.000. */
function numberOrNull(value: string): number | null {
  const typed = value.trim();
  if (!typed) return null;
  if (POINT_GROUPED.test(typed)) return Number.NaN;
  if (PLAIN_NUMBER.test(typed)) return Number(typed);
  return GROUPED_NUMBER.test(typed) ? Number(typed.replace(/[, \u00A0\u202F]/g, "")) : Number.NaN;
}

/** The group's fields for a saved location's details, empty for none. */
export function listingDetailsFormFrom(location: Partial<ReceptionistListingDetails> | null | undefined): ListingDetailsForm {
  return {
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

/** The details as the server takes them: numbers, null for empty, a price's currency and an area's units from the country unless chosen, and neither without its number. */
export function listingDetailsPayload(form: ListingDetailsForm, countryCode: string): ReceptionistListingDetails {
  const listPrice = numberOrNull(form.listPrice);
  const livingArea = numberOrNull(form.livingArea);
  return {
    listPrice,
    listPriceCurrency: listPrice === null ? null : form.listPriceCurrency.trim().toUpperCase() || defaultListingCurrency(countryCode),
    standardStatus: (form.standardStatus || null) as ListingStandardStatus | null,
    bedroomsTotal: numberOrNull(form.bedroomsTotal),
    bathroomsTotalInteger: numberOrNull(form.bathroomsTotalInteger),
    livingArea,
    livingAreaUnits: livingArea === null ? null : (form.livingAreaUnits || defaultAreaUnits(countryCode)) as LivingAreaUnits,
    yearBuilt: numberOrNull(form.yearBuilt),
    listingId: form.listingId.trim() || null,
  };
}

/** The numbers the form can't send: one it can't read (number), and one the server's rules refuse (range): a price or area not above 0, rooms not a whole number from 0 to 99, a year outside 1000-2100. */
export function listingDetailRanges(form: ListingDetailsForm): Partial<Record<NumberField, "number" | "range">> {
  const issues: Partial<Record<NumberField, "number" | "range">> = {};
  for (const field of NUMBER_FIELDS) {
    const value = numberOrNull(form[field]);
    if (value === null) continue;
    if (Number.isNaN(value)) issues[field] = "number";
    else if (!receptionistLocationFields[field].safeParse(value).success) issues[field] = "range";
  }
  return issues;
}

type Props = {
  value: ListingDetailsForm;
  countryCode: string;
  onChange: (value: ListingDetailsForm) => void;
  /** Each field's message when it has an issue to mark. */
  issueMessage: (field: keyof ListingDetailsForm) => string | null;
};

export function ListingDetailsGroup({ value, countryCode, onChange, issueMessage }: Props) {
  const { i18n, t } = useTranslation("receptionists");
  const locale = intlLocale(i18n.resolvedLanguage ?? i18n.language);
  // Browsers from before 2022, such as Safari 15.3, can't list every currency: the usual ones then.
  const currencyCodes = useMemo(() => (typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [...new Set(Object.values(COUNTRY_CURRENCIES))].sort()), []);
  const currencyLabel = useMemo(() => {
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([locale], { type: "currency" }) : null;
    return (code: string) => `${code} · ${names?.of(code) ?? code}`;
  }, [locale]);
  const id = (field: keyof ListingDetailsForm) => `receptionist-listing-${field}`;
  const change = (field: keyof ListingDetailsForm, next: string) => onChange({ ...value, [field]: next });
  const invalid = (field: keyof ListingDetailsForm) => (issueMessage(field) ? true : undefined);
  const describedBy = (field: keyof ListingDetailsForm) => (invalid(field) ? `${id(field)}-error` : undefined);
  const errorOf = (field: keyof ListingDetailsForm) => {
    const message = issueMessage(field);
    return message ? <FieldError id={`${id(field)}-error`}>{message}</FieldError> : null;
  };
  const numberField = (field: NumberField, className: string, decimal: boolean) => (
    <Field className={className} data-invalid={invalid(field)}>
      <FieldLabel htmlFor={id(field)}>{t(`editor.location.listing.${field}`)}</FieldLabel>
      <Input id={id(field)} type="text" inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" value={value[field]} onChange={(event) => change(field, event.target.value)} aria-invalid={invalid(field)} aria-describedby={describedBy(field)} />
      {errorOf(field)}
    </Field>
  );
  const select = (field: "standardStatus" | "listPriceCurrency" | "livingAreaUnits", shown: string, options: Array<{ value: string; label: string }>, className: string) => (
    <Field className={className} data-invalid={invalid(field)}>
      <FieldLabel htmlFor={id(field)}>{t(`editor.location.listing.${field}`)}</FieldLabel>
      <NativeSelect id={id(field)} className="w-full" value={shown} onChange={(event) => change(field, event.target.value)} aria-invalid={invalid(field)} aria-describedby={describedBy(field)}>
        {options.map((option) => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
      </NativeSelect>
      {errorOf(field)}
    </Field>
  );
  const currency = value.listPriceCurrency || defaultListingCurrency(countryCode) || "";
  // The one saved stays a choice where the browser's list lacks it.
  const codes = currency && !currencyCodes.includes(currency) ? [...currencyCodes, currency].sort() : currencyCodes;

  return (
    <FieldSet className="gap-3 sm:col-span-4">
      <FieldLegend variant="label" className="mb-0">{t("editor.location.listing.title")}</FieldLegend>
      <FieldDescription>{t("editor.location.listing.hint")}</FieldDescription>
      <div className="grid gap-4 sm:grid-cols-4">
        {select("standardStatus", value.standardStatus, [{ value: "", label: t("editor.location.listing.noStatus") }, ...LISTING_STANDARD_STATUSES.map((status) => ({ value: status, label: t(`editor.location.statuses.${status}`) }))], "sm:col-span-2")}
        <Field className="sm:col-span-2" data-invalid={invalid("listingId")}>
          <FieldLabel htmlFor={id("listingId")}>{t("editor.location.listing.listingId")}</FieldLabel>
          <Input id={id("listingId")} maxLength={RECEPTIONIST_LISTING_LIMITS.listingId} value={value.listingId} onChange={(event) => change("listingId", event.target.value)} aria-invalid={invalid("listingId")} aria-describedby={describedBy("listingId")} />
          {errorOf("listingId")}
        </Field>
        {numberField("listPrice", "sm:col-span-2", true)}
        {select("listPriceCurrency", currency, [...(currency ? [] : [{ value: "", label: t("editor.location.listing.chooseCurrency") }]), ...codes.map((code) => ({ value: code, label: currencyLabel(code) }))], "sm:col-span-2")}
        {numberField("bedroomsTotal", "sm:col-span-1", false)}
        {numberField("bathroomsTotalInteger", "sm:col-span-1", false)}
        {numberField("yearBuilt", "sm:col-span-2", false)}
        {numberField("livingArea", "sm:col-span-2", true)}
        {select("livingAreaUnits", value.livingAreaUnits || defaultAreaUnits(countryCode), LIVING_AREA_UNITS.map((units) => ({ value: units, label: t(`editor.location.areaUnits.${units}`) })), "sm:col-span-2")}
      </div>
    </FieldSet>
  );
}
