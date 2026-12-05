import { publicProfilePath, type ApiPublicProfile, type ApiPublicProfileUpdate, type PublicProfileSettings } from "@lobbystack/shared";

import type { PublicProfileSettingsView } from "../publicProfiles";

// The public page's settings in the v1 API's names, both ways: what
// GET /public-profile answers, and what PATCH /public-profile makes of the
// fields it is sent. A new setting of the page goes in both.

/** The page settings in the API's names, with the page's address on the dashboard's domain. */
export function serializePublicProfile(view: Pick<PublicProfileSettingsView, "slug" | "publishedAt" | "updatedAt" | "settings">, appOrigin: string): ApiPublicProfile {
  const { settings } = view;
  const { address } = settings;
  return {
    slug: view.slug,
    url: new URL(publicProfilePath(view.slug), appOrigin).toString(),
    published: settings.published,
    published_at: view.publishedAt,
    category: settings.category,
    description: settings.description,
    address: { line1: address.line1, line2: address.line2, city: address.city, region: address.region, postal_code: address.postalCode, country_code: address.countryCode },
    public_email: settings.publicEmail,
    show_phone: settings.showPhone,
    show_hours: settings.showHours,
    show_services: settings.showServices,
    show_map: settings.showMap,
    widget_key_id: settings.widgetKeyId,
    widget_mode: settings.widgetMode,
    updated_at: view.updatedAt,
  };
}

/** The settings with the fields sent over them, and the address parts sent over the address. */
export function publicProfileWith(current: PublicProfileSettings, input: ApiPublicProfileUpdate): PublicProfileSettings {
  const address = input.address ?? {};
  const or = <T>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);
  return {
    published: or(input.published, current.published),
    category: or(input.category, current.category),
    description: or(input.description, current.description),
    address: {
      line1: or(address.line1, current.address.line1),
      line2: or(address.line2, current.address.line2),
      city: or(address.city, current.address.city),
      region: or(address.region, current.address.region),
      postalCode: or(address.postal_code, current.address.postalCode),
      countryCode: or(address.country_code, current.address.countryCode),
    },
    publicEmail: or(input.public_email, current.publicEmail),
    showPhone: or(input.show_phone, current.showPhone),
    showHours: or(input.show_hours, current.showHours),
    showServices: or(input.show_services, current.showServices),
    showMap: or(input.show_map, current.showMap),
    widgetKeyId: or(input.widget_key_id, current.widgetKeyId),
    widgetMode: or(input.widget_mode, current.widgetMode),
  };
}
