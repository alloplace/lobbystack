// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { locationAddressKey, NO_LISTING_DETAILS } from "@lobbystack/shared";

import agentEn from "../../../public/locales/en/agent.json";
import en from "../../../public/locales/en/receptionists.json";
import type { ReceptionistOption } from "./receptionist-choices";
import { ReceptionistEditor, type EditableReceptionist, type ReceptionistEditorValues } from "./receptionist-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS: "receptionists", interpolation: { escapeValue: false }, resources: { en: { receptionists: en, agent: agentEn } } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function receptionist(id: string, name: string, values: Partial<ReceptionistOption> = {}): ReceptionistOption {
  return { id, name, description: "", handle: null, isDefault: false, status: "active", listed: true, sortOrder: 0, locale: null, knowledgeScope: "audience", ...values };
}

const FRONT_DESK = receptionist("00000000-0000-4000-8000-0000000000a1", "Front desk", { isDefault: true, knowledgeScope: "all", description: "Bookings and general questions" });
const KITSILANO = receptionist("00000000-0000-4000-8000-0000000000a2", "Kitsilano clinic", { handle: "kitsilano", description: "Our clinic on West 4th", locale: "fr", listed: false });
const BILLING = receptionist("00000000-0000-4000-8000-0000000000a3", "Billing", { handle: "billing", status: "paused" });

function renderEditor(props: Partial<Parameters<typeof ReceptionistEditor>[0]> = {}) {
  const save = vi.fn<(values: ReceptionistEditorValues) => void>();
  const onOpenChange = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <ReceptionistEditor open onOpenChange={onOpenChange} editing={null} receptionists={[FRONT_DESK, KITSILANO, BILLING]} businessSlug="clinic" businessLocale="en" pending={false} error={null} save={save} {...props} />
    </I18nextProvider>,
  );
  return { save, onOpenChange };
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

describe("adding a receptionist", () => {
  it("opens empty, copying the default receptionist's settings", () => {
    renderEditor();
    expect(screen.getByRole("dialog", { name: "Add a receptionist" })).toBeTruthy();
    expect(field("Name").value).toBe("");
    expect(field("Page address").placeholder).toBe("kitsilano");
    expect(screen.getByText("/profile/clinic/")).toBeTruthy();
    expect((screen.getByLabelText("Language") as HTMLSelectElement).value).toBe("");
    expect(screen.getByRole("option", { name: "Business language (English)" })).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Articles for everyone, and the ones chosen for it" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("switch", { name: "Listed on the business page" }) as HTMLElement).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("combobox", { name: "Copy settings from Front desk" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add receptionist" })).toBeTruthy();
  });

  it("asks for a name before saving", async () => {
    const { save } = renderEditor();
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Give the receptionist a name.")).toBeTruthy();
    expect(field("Name").getAttribute("aria-invalid")).toBe("true");
    await userEvent.type(field("Name"), "   ");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
  });

  it("refuses a page address that can't be one", async () => {
    const { save } = renderEditor();
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.type(field("Page address"), "gastown store!");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Use lower-case letters and digits, joined by single dashes.")).toBeTruthy();
    await userEvent.clear(field("Page address"));
    await userEvent.type(field("Page address"), "Gastown-Store");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    // Capitals are lowered, as the server does.
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ handle: "gastown-store" }));
  });

  it("saves what was chosen, trimmed, with the receptionist to copy", async () => {
    const { save } = renderEditor();
    await userEvent.type(field("Name"), "  Gastown store ");
    await userEvent.type(field("What it helps with"), " Our store on Water Street ");
    await userEvent.selectOptions(screen.getByLabelText("Language"), "es");
    await userEvent.click(screen.getByRole("radio", { name: "Every article" }));
    await userEvent.click(screen.getByRole("switch", { name: "Listed on the business page" }));
    await userEvent.click(screen.getByRole("combobox", { name: /^Copy settings from/ }));
    await userEvent.click(screen.getByRole("option", { name: /Kitsilano clinic/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith({ name: "Gastown store", description: "Our store on Water Street", handle: "", locale: "es", knowledgeScope: "all", listed: false, copyFromId: KITSILANO.id, location: null, hours: null });
  });

  it("shows the copy choice with the default receptionist alone", () => {
    renderEditor({ receptionists: [FRONT_DESK] });
    expect(screen.getByRole("combobox", { name: "Copy settings from Front desk" })).toBeTruthy();
  });

  it("says why the server refused, and waits while saving", () => {
    renderEditor({ pending: true, error: "Another receptionist already uses this page address." });
    expect(screen.getByRole("alert").textContent).toBe("Another receptionist already uses this page address.");
    const button = screen.getByRole("button", { name: "Adding…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe("a save the dialog blocks", () => {
  // The dialog scrolls: a mark below the fold, such as a listing's price, was left unseen.
  it("moves to the first field it marks", async () => {
    const { save } = renderEditor();
    await userEvent.type(field("Unit"), "1504");
    await userEvent.type(field("City"), "Vancouver");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field("Name"));
    await userEvent.type(field("Name"), "Harbour desk");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field("Street name"));
  });
});

describe("editing a receptionist", () => {
  it("opens with what it has, and nothing to copy", async () => {
    const { save } = renderEditor({ editing: KITSILANO });
    expect(screen.getByRole("dialog", { name: "Edit Kitsilano clinic" })).toBeTruthy();
    expect(field("Name").value).toBe("Kitsilano clinic");
    expect(field("What it helps with").value).toBe("Our clinic on West 4th");
    expect(field("Page address").value).toBe("kitsilano");
    expect((screen.getByLabelText("Language") as HTMLSelectElement).value).toBe("fr");
    expect((screen.getByRole("switch", { name: "Listed on the business page" }) as HTMLElement).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("combobox", { name: /^Copy settings from/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenCalledExactlyOnceWith({ name: "Kitsilano clinic", description: "Our clinic on West 4th", handle: "kitsilano", locale: "fr", knowledgeScope: "audience", listed: false, copyFromId: null, location: null, hours: null });
  });

  it("keeps the default receptionist's page, language and listing, and lets its knowledge change", async () => {
    const { save } = renderEditor({ editing: FRONT_DESK });
    expect(field("Page address").disabled).toBe(true);
    expect(screen.getByText("The default receptionist answers the business page itself.")).toBeTruthy();
    expect((screen.getByLabelText("Language") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText("The default receptionist speaks the business's language, which AI settings sets.")).toBeTruthy();
    const listed = screen.getByRole("switch", { name: "Listed on the business page" });
    expect(listed.hasAttribute("data-disabled")).toBe(true);
    await userEvent.click(listed);
    expect(listed.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("The default receptionist is always listed.")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Every article" }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "Articles for everyone, and the ones chosen for it" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ knowledgeScope: "audience", handle: "" }));
  });

  it("fills the form afresh each time it opens", async () => {
    const { rerender } = render(<div />);
    const save = vi.fn();
    const editor = (open: boolean, editing: ReceptionistOption | null) => (
      <I18nextProvider i18n={i18n}>
        <ReceptionistEditor open={open} onOpenChange={vi.fn()} editing={editing} receptionists={[FRONT_DESK, KITSILANO]} businessSlug="clinic" businessLocale="en" pending={false} error={null} save={save} />
      </I18nextProvider>
    );
    rerender(editor(true, null));
    await userEvent.type(field("Name"), "Draft");
    rerender(editor(false, null));
    rerender(editor(true, KITSILANO));
    expect(field("Name").value).toBe("Kitsilano clinic");
    rerender(editor(false, KITSILANO));
    rerender(editor(true, null));
    expect(field("Name").value).toBe("");
  });
});

describe("a receptionist's opening hours", () => {
  // The business: Monday to Friday, 9:00 to 17:00.
  const WEEKDAYS = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 540, closeMinutes: 1020 }));
  const SATURDAY = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];
  const closeWeekdays = async () => { for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await userEvent.click(screen.getByRole("switch", { name: `Open on ${day}` })); };

  it("keeps the business's hours unless told otherwise, naming them", async () => {
    const { save } = renderEditor({ businessHours: WEEKDAYS });
    expect((screen.getByRole("radio", { name: /^Same as the business/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("Mon–Fri 09:00–17:00")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Open on Saturday" })).toBeNull();
    await userEvent.type(field("Name"), "Harbour desk");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hours: null }));
  });

  // A listing in another city keeps the business's clock: the week is in the business's time zone.
  it("names the business's time zone its hours are in, and none while it loads", () => {
    renderEditor({ businessHours: WEEKDAYS, businessTimezone: "America/Vancouver" });
    // "Pacific Time (Canada)" in Node's ICU: Vancouver isn't the zone's main city.
    expect(screen.getByText(/^Times are in the business's time zone, Pacific Time\b/)).toBeTruthy();
    cleanup();
    renderEditor({ businessHours: WEEKDAYS });
    expect(screen.queryByText(/^Times are in/)).toBeNull();
  });

  it("starts its own hours from the business's week, and sends the week chosen", async () => {
    const { save } = renderEditor({ businessHours: WEEKDAYS });
    await userEvent.type(field("Name"), "Harbour desk");
    await userEvent.click(screen.getByRole("radio", { name: "Its own hours" }));
    expect(screen.getByRole("switch", { name: "Open on Monday" }).getAttribute("aria-checked")).toBe("true");
    expect(field("Monday closing time").value).toBe("17:00");
    await closeWeekdays();
    await userEvent.click(screen.getByRole("switch", { name: "Open on Saturday" }));
    fireEvent.change(field("Saturday opening time"), { target: { value: "10:00" } });
    fireEvent.change(field("Saturday closing time"), { target: { value: "14:00" } });
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hours: SATURDAY }));
  });

  it("marks a day whose times don't work, and a week closed every day, only after Save", async () => {
    const { save } = renderEditor({ businessHours: WEEKDAYS });
    await userEvent.type(field("Name"), "Harbour desk");
    await userEvent.click(screen.getByRole("radio", { name: "Its own hours" }));
    fireEvent.change(field("Monday closing time"), { target: { value: "08:00" } });
    expect(screen.queryByText(/^Check Monday/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Check Monday: each closing time must come after its opening time, with no overlaps.")).toBeTruthy();
    // Closed every day is no week of its own: pausing it stops it answering.
    await closeWeekdays();
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Open it on at least one day, or choose Same as the business. To stop it answering, pause it.")).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: /^Same as the business/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hours: null }));
  });

  it("starts its own week closed when the business has no hours yet, and says so", async () => {
    renderEditor({ businessHours: [] });
    expect(screen.getByText("Not set yet")).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: "Its own hours" }));
    expect(screen.getByRole("switch", { name: "Open on Monday" }).getAttribute("aria-checked")).toBe("false");
  });

  it("opens with the receptionist's own hours, and gives it the business's again", async () => {
    const { save } = renderEditor({ editing: { ...KITSILANO, hours: SATURDAY }, businessHours: WEEKDAYS });
    expect((screen.getByRole("radio", { name: "Its own hours" }) as HTMLInputElement).checked).toBe(true);
    expect(field("Saturday opening time").value).toBe("10:00");
    expect(screen.getByRole("switch", { name: "Open on Monday" }).getAttribute("aria-checked")).toBe("false");
    await userEvent.click(screen.getByRole("radio", { name: /^Same as the business/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hours: null }));
  });

  it("tells the default receptionist's editor where the business's hours change, and sends none", async () => {
    const { save } = renderEditor({ editing: FRONT_DESK, businessHours: WEEKDAYS });
    expect(screen.queryByRole("radio", { name: "Its own hours" })).toBeNull();
    expect(screen.getByText("The default receptionist answers for the business, so it keeps the business's opening hours.")).toBeTruthy();
    expect(screen.getByText("Mon–Fri 09:00–17:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Change them in AI settings" }).getAttribute("href")).toBe("/agent/basic-settings#opening-hours");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save.mock.calls[0]![0]).not.toHaveProperty("hours");
  });
});

describe("a receptionist's location", () => {
  const sampleStreet = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Corner unit on the 15th floor.", ...NO_LISTING_DETAILS, updatedAt: "2026-12-01T18:30:00.000Z" };
  const located: EditableReceptionist = { ...KITSILANO, location: sampleStreet };
  const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement;

  it("opens empty in the business page's country, with that country's provinces", () => {
    renderEditor({ defaultCountry: "CA" });
    expect(screen.getByRole("group", { name: "Location (optional)" })).toBeTruthy();
    for (const name of ["Unit", "Street number", "Street name", "City", "Postal code"]) expect(field(name).value).toBe("");
    expect(select("Country").value).toBe("CA");
    expect(select("Province or state").value).toBe("");
    expect(screen.getByRole("option", { name: "BC" })).toBeTruthy();
    expect(screen.getByText("0 of 2,000 characters")).toBeTruthy();
    expect(document.querySelector("[aria-invalid=true]")).toBeNull();
  });

  it("asks for a country when the business page has none", () => {
    renderEditor();
    expect(select("Country").value).toBe("");
    expect(screen.getByRole("option", { name: "Choose a country" })).toBeTruthy();
    // Outside Canada and the United States the region is typed.
    expect(screen.getByLabelText("Province or state").tagName).toBe("INPUT");
  });

  it("saves the location typed, each field trimmed and an empty one as null", async () => {
    const { save } = renderEditor({ defaultCountry: "CA" });
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.type(field("Street number"), " 100 ");
    await userEvent.type(field("Street name"), "Sample Street");
    await userEvent.type(field("City"), "Vancouver");
    await userEvent.selectOptions(select("Province or state"), "BC");
    await userEvent.type(field("Postal code"), "v6c 0a1");
    await userEvent.type(field("About this location"), "  Ground floor, by the bike racks. ");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      location: { unitNumber: null, streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "v6c 0a1", countryCode: "CA", summary: "Ground floor, by the bike racks.", ...NO_LISTING_DETAILS },
    }));
  });

  it("marks what keeps a location from being saved after Save, and saves once it's fixed", async () => {
    const { save } = renderEditor({ defaultCountry: "US" });
    await userEvent.type(field("Name"), "Seattle office");
    await userEvent.type(field("Street number"), "500");
    expect(screen.queryByText("Add the street name the unit or street number is on.")).toBeNull();
    await userEvent.type(field("Postal code"), "V6C 0A1");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Add the street name the unit or street number is on.")).toBeTruthy();
    expect(screen.getByText("Use a ZIP code, such as 98101 or 98101-1234.")).toBeTruthy();
    expect(field("Street name").getAttribute("aria-invalid")).toBe("true");
    expect(field("Street name").getAttribute("aria-describedby")).toBe("receptionist-location-streetName-error");
    expect(field("Street number").getAttribute("aria-invalid")).toBeNull();

    await userEvent.type(field("Street name"), "Pine Street");
    await userEvent.clear(field("Postal code"));
    await userEvent.type(field("Postal code"), "98101");
    expect(screen.queryByText("Add the street name the unit or street number is on.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ location: expect.objectContaining({ streetNumber: "500", streetName: "Pine Street", postalCode: "98101", countryCode: "US" }) }));
  });

  it("marks the field the server refused, such as About this location too long for calls, until it changes", async () => {
    renderEditor({ editing: located, error: "About this location is too long for calls. Shorten it and save again.", locationRefusal: { field: "summary", code: "summary_tokens", value: sampleStreet.summary } });
    expect(field("About this location").getAttribute("aria-invalid")).toBe("true");
    // Its hint, that chats and calls read it first, is read out with it, and then the refusal.
    expect(field("About this location").getAttribute("aria-describedby")).toBe("receptionist-location-summary-hint receptionist-location-summary-error");
    expect(document.getElementById("receptionist-location-summary-hint")?.textContent).toBe("Its chats and calls read this before anything else, and may repeat any of it to callers and visitors.");
    expect(screen.getByText("This is too long for calls. Shorten it.")).toBeTruthy();
    await userEvent.type(field("About this location"), " Ask at the desk.");
    expect(field("About this location").getAttribute("aria-invalid")).toBeNull();
    expect(field("About this location").getAttribute("aria-describedby")).toBe("receptionist-location-summary-hint");
    expect(screen.queryByText("This is too long for calls. Shorten it.")).toBeNull();
  });

  it("asks for a country before a location without one is saved", async () => {
    const { save } = renderEditor();
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.type(field("City"), "Vancouver");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Choose the country it's in.")).toBeTruthy();
  });

  it("reads a country alone, or a section left empty, as no location", async () => {
    const { save } = renderEditor({ defaultCountry: "CA" });
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.type(field("City"), "   ");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ location: null }));
  });

  it("clears a province that isn't in the new country's list", async () => {
    renderEditor({ editing: located });
    expect(select("Province or state").value).toBe("BC");
    await userEvent.selectOptions(select("Country"), "US");
    expect(select("Province or state").value).toBe("");
    await userEvent.selectOptions(select("Province or state"), "WA");
    await userEvent.selectOptions(select("Country"), "FR");
    expect((screen.getByLabelText("Province or state") as HTMLInputElement).value).toBe("");
  });

  it("opens with the receptionist's location and when it was saved, and removes it when every field is emptied", async () => {
    const { save } = renderEditor({ editing: located, defaultCountry: "US" });
    expect(field("Unit").value).toBe("1504");
    expect(field("Street name").value).toBe("Sample Street");
    expect(select("Country").value).toBe("CA");
    expect(field("About this location").value).toBe("Corner unit on the 15th floor.");
    expect(screen.getByText(/^30 of 2,000 characters · updated Dec 1, 2026/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Corner unit on the 15th floor.", ...NO_LISTING_DETAILS } }));

    for (const name of ["Unit", "Street number", "Street name", "City", "Postal code", "About this location"]) await userEvent.clear(field(name));
    await userEvent.selectOptions(select("Province or state"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: null }));
  });

  it("keeps a listing's details through a save that changes its address", async () => {
    const details = { listPrice: 1_250_000, listPriceCurrency: "CAD", standardStatus: "active" as const, bedroomsTotal: 0, bathroomsTotalInteger: 1, livingArea: 612.5, livingAreaUnits: "square_feet" as const, yearBuilt: 2016, listingId: "R0000001" };
    const { save } = renderEditor({ editing: { ...located, location: { ...sampleStreet, ...details } } });
    await userEvent.clear(field("Street number"));
    await userEvent.type(field("Street number"), "102");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: { unitNumber: "1504", streetNumber: "102", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Corner unit on the 15th floor.", ...details } }));
  });
});

describe("a listing", () => {
  const sampleStreet = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: "Two bedrooms.", ...NO_LISTING_DETAILS, updatedAt: "2026-12-01T18:30:00.000Z" };
  const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement;
  const needsAddress = "A listing needs its address: give its street, city or postal code.";

  it("calls the section Listing address, required, with About this listing", () => {
    renderEditor({ listings: true, defaultCountry: "CA" });
    expect(screen.getByRole("group", { name: "Listing address (required)" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Location (optional)" })).toBeNull();
    expect(screen.getByText("Where this listing is. Its chats and calls give this address, never the business page's.")).toBeTruthy();
    expect(field("About this listing").value).toBe("");
    expect(screen.queryByLabelText("About this location")).toBeNull();
  });

  it("won't add a listing without its address, and says so on the street until it has one", async () => {
    const { save } = renderEditor({ listings: true, defaultCountry: "CA" });
    await userEvent.type(field("Name"), "22 Other Road");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(needsAddress)).toBeTruthy();
    expect(field("Street name").getAttribute("aria-invalid")).toBe("true");
    expect(field("Street name").getAttribute("aria-describedby")).toBe("receptionist-location-streetName-error");
    await userEvent.type(field("City"), "Vancouver");
    expect(screen.queryByText(needsAddress)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ location: expect.objectContaining({ city: "Vancouver", countryCode: "CA" }) }));
  });

  // "Or leave the location empty" is wrong for a listing, which can't be left without one.
  it("asks a listing with only About this listing for its address, not to empty it", async () => {
    const { save } = renderEditor({ listings: true, defaultCountry: "CA" });
    await userEvent.type(field("Name"), "22 Other Road");
    await userEvent.type(field("About this listing"), "Two bedrooms.");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(needsAddress)).toBeTruthy();
    expect(screen.queryByText(/leave the location empty/)).toBeNull();
  });

  it("won't remove a listing's address", async () => {
    const { save } = renderEditor({ listings: true, editing: { ...KITSILANO, location: sampleStreet } });
    for (const name of ["Unit", "Street number", "Street name", "City", "Postal code", "About this listing"]) await userEvent.clear(field(name));
    await userEvent.selectOptions(select("Province or state"), "");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(needsAddress)).toBeTruthy();
  });

  it("marks the street when the server refuses a listing without its address", () => {
    renderEditor({ listings: true, editing: KITSILANO, error: needsAddress, locationRefusal: { field: "streetName", code: "listing_address", value: null } });
    expect(field("Street name").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText(needsAddress)).toHaveLength(2);
  });

  it("keeps a location optional where receptionists aren't listings", async () => {
    const { save } = renderEditor({ listings: false });
    expect(screen.getByRole("group", { name: "Location (optional)" })).toBeTruthy();
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ location: null }));
  });
});

describe("two receptionists at one address", () => {
  const key = locationAddressKey({ unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", postalCode: "V6C 0A1" });
  const warning = "Kitsilano clinic already has this address. You can still save.";

  it("warns when another receptionist that isn't archived has the address typed, naming it, and still saves", async () => {
    const { save } = renderEditor({ receptionists: [FRONT_DESK, { ...KITSILANO, addressKey: key }, BILLING], defaultCountry: "CA" });
    await userEvent.type(field("Name"), "Gastown store");
    await userEvent.type(field("Unit"), "1504");
    await userEvent.type(field("Street number"), "100");
    await userEvent.type(field("Street name"), "sample  street");
    await userEvent.type(field("City"), "Vancouver");
    expect(screen.queryByText(warning)).toBeNull();
    // Case and spaces don't count.
    await userEvent.type(field("Postal code"), "v6c0a1");
    expect(screen.getByRole("status").textContent).toBe(warning);
    await userEvent.click(screen.getByRole("button", { name: "Add receptionist" }));
    expect(save).toHaveBeenCalledOnce();
  });

  it("says nothing about the receptionist being edited, or another unit in the building", async () => {
    const located: EditableReceptionist = { ...KITSILANO, addressKey: key, location: { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null, ...NO_LISTING_DETAILS, updatedAt: "2026-12-01T18:30:00.000Z" } };
    renderEditor({ editing: located, receptionists: [FRONT_DESK, located] });
    expect(screen.queryByText(warning)).toBeNull();
    cleanup();
    renderEditor({ receptionists: [FRONT_DESK, { ...KITSILANO, addressKey: key }], defaultCountry: "CA" });
    for (const [name, value] of [["Unit", "1505"], ["Street number", "100"], ["Street name", "Sample Street"], ["City", "Vancouver"], ["Postal code", "V6C 0A1"]] as const) await userEvent.type(field(name), value);
    expect(screen.queryByText(warning)).toBeNull();
  });
});

describe("a listing's details", () => {
  const sampleStreet = { unitNumber: "1504", streetNumber: "100", streetName: "Sample Street", city: "Vancouver", stateOrProvince: "BC", postalCode: "V6C 0A1", countryCode: "CA", summary: null, ...NO_LISTING_DETAILS, updatedAt: "2026-12-01T18:30:00.000Z" };
  const located: EditableReceptionist = { ...KITSILANO, location: sampleStreet };
  const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement;
  const details = () => screen.queryByRole("group", { name: "Listing details" });

  it("shows them on a listing, and elsewhere only for a receptionist that has some", () => {
    renderEditor({ listings: true, editing: located });
    expect(details()).toBeTruthy();
    for (const name of ["Status", "Asking price", "Currency", "Bedrooms", "Bathrooms", "Living area", "Area units", "Year built", "MLS® number"]) expect(screen.getByLabelText(name)).toBeTruthy();
    cleanup();
    renderEditor({ listings: false, editing: located });
    expect(details()).toBeNull();
    expect(screen.queryByLabelText("Asking price")).toBeNull();
    cleanup();
    renderEditor({ listings: false, editing: { ...located, location: { ...sampleStreet, bedroomsTotal: 2 } } });
    expect(details()).toBeTruthy();
    expect(field("Bedrooms").value).toBe("2");
  });

  it("takes the currency and area units from the country until one is chosen, and sends numbers", async () => {
    const { save } = renderEditor({ listings: true, editing: located });
    expect(select("Currency").value).toBe("CAD");
    expect(select("Area units").value).toBe("square_feet");
    await userEvent.selectOptions(select("Status"), "Active");
    await userEvent.type(field("Asking price"), "1250000");
    await userEvent.type(field("Bedrooms"), "2");
    await userEvent.type(field("Bathrooms"), "1");
    await userEvent.type(field("Living area"), "812.5");
    await userEvent.type(field("Year built"), "2016");
    await userEvent.type(field("MLS® number"), " R0000001 ");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: expect.objectContaining({ listPrice: 1_250_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 1, livingArea: 812.5, livingAreaUnits: "square_feet", yearBuilt: 2016, listingId: "R0000001" }) }));

    await userEvent.selectOptions(select("Country"), "US");
    expect(select("Currency").value).toBe("USD");
    await userEvent.selectOptions(select("Currency"), "EUR");
    await userEvent.selectOptions(select("Area units"), "square_meters");
    await userEvent.selectOptions(select("Country"), "CA");
    // A currency and units chosen stay when the country changes.
    expect(select("Currency").value).toBe("EUR");
    expect(select("Area units").value).toBe("square_meters");
  });

  // Bulgaria joined the euro area on January 1, 2026.
  it("starts a listing in the euro area, Bulgaria included, in euros and square metres", () => {
    for (const countryCode of ["FR", "BG"]) {
      renderEditor({ listings: true, editing: { ...located, location: { ...sampleStreet, countryCode, stateOrProvince: null, postalCode: null } } });
      expect(select("Currency").value).toBe("EUR");
      expect(select("Area units").value).toBe("square_meters");
      cleanup();
    }
  });

  // Browsers from before 2022, such as Safari 15.3, can't list currencies: the dialog failed to open.
  it("offers the usual currencies, and the one saved, where the browser can't list them", () => {
    const supported = Intl.supportedValuesOf;
    Object.defineProperty(Intl, "supportedValuesOf", { value: undefined, configurable: true, writable: true });
    try {
      renderEditor({ listings: true, editing: { ...located, location: { ...sampleStreet, listPrice: 45_000_000, listPriceCurrency: "JPY" } } });
      expect(select("Currency").value).toBe("JPY");
      expect(screen.getByRole("option", { name: /^CAD · / })).toBeTruthy();
      expect(screen.getByRole("option", { name: /^EUR · / })).toBeTruthy();
    } finally {
      Object.defineProperty(Intl, "supportedValuesOf", { value: supported, configurable: true, writable: true });
    }
  });

  it("sends no currency or units without a price or an area", async () => {
    const { save } = renderEditor({ listings: true, editing: located });
    await userEvent.type(field("Bedrooms"), "3");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: expect.objectContaining({ bedroomsTotal: 3, listPrice: null, listPriceCurrency: null, livingArea: null, livingAreaUnits: null }) }));
  });

  // A number input drops what it can't read, so "1,250,000" was saved as no price, without a word.
  it("reads a number typed with its thousands, and marks one it can't read, saving nothing", async () => {
    const { save } = renderEditor({ listings: true, editing: located });
    expect(field("Asking price").getAttribute("type")).toBe("text");
    expect(field("Asking price").getAttribute("inputmode")).toBe("decimal");
    expect(field("Bedrooms").getAttribute("inputmode")).toBe("numeric");
    await userEvent.type(field("Asking price"), "1,25,000");
    await userEvent.type(field("Living area"), "812,5");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getAllByText("Type a number, such as 1,250,000 or 812.5.")).toHaveLength(2);
    expect(field("Living area").getAttribute("aria-invalid")).toBe("true");

    await userEvent.clear(field("Asking price"));
    await userEvent.type(field("Asking price"), "1,250,000");
    await userEvent.clear(field("Living area"));
    await userEvent.type(field("Living area"), "1 812.5");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: expect.objectContaining({ listPrice: 1_250_000, livingArea: 1812.5 }) }));
  });

  // In Spanish, French or Serbian, "250.000" is two hundred fifty thousand: read as a decimal, it saved a price of 250.
  it("marks a number with a point before three digits, which may group its thousands, and saves nothing", async () => {
    const { save } = renderEditor({ listings: true, editing: located });
    await userEvent.type(field("Asking price"), "250.000");
    await userEvent.type(field("Living area"), "1.200");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getAllByText("Type a number, such as 1,250,000 or 812.5.")).toHaveLength(2);
    expect(field("Asking price").getAttribute("aria-invalid")).toBe("true");

    await userEvent.clear(field("Asking price"));
    await userEvent.type(field("Asking price"), "250000");
    await userEvent.clear(field("Living area"));
    await userEvent.type(field("Living area"), "0.125");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: expect.objectContaining({ listPrice: 250_000, livingArea: 0.125 }) }));
  });

  it("marks a price without a currency and numbers out of range, and saves nothing", async () => {
    const { save } = renderEditor({ listings: true, editing: { ...located, location: { ...sampleStreet, countryCode: "JP", stateOrProvince: null, postalCode: null } } });
    expect(select("Currency").value).toBe("");
    await userEvent.type(field("Asking price"), "0");
    await userEvent.type(field("Bedrooms"), "1.5");
    await userEvent.type(field("Year built"), "202");
    await userEvent.type(field("Living area"), "60");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText("Give an asking price above 0.")).toBeTruthy();
    expect(screen.getByText("Use a whole number from 0 to 99.")).toBeTruthy();
    expect(screen.getByText("Use a year from 1000 to 2100.")).toBeTruthy();
    expect(field("Asking price").getAttribute("aria-invalid")).toBe("true");

    await userEvent.clear(field("Asking price"));
    await userEvent.type(field("Asking price"), "45000000");
    await userEvent.clear(field("Bedrooms"));
    await userEvent.clear(field("Year built"));
    expect(screen.getByText("Choose the asking price's currency.")).toBeTruthy();
    expect(select("Currency").getAttribute("aria-invalid")).toBe("true");
    await userEvent.selectOptions(select("Currency"), "JPY");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ location: expect.objectContaining({ listPrice: 45_000_000, listPriceCurrency: "JPY", livingArea: 60, livingAreaUnits: "square_meters" }) }));
  });
});
