// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";

import { AgentBasicSettingsPage } from "./live-agent-basic-settings-surface";
import { testNavigation } from "@/lib/navigation-testing";
import { createRecordedBrowserTelemetry } from "@/lib/telemetry-testing";

// Texts on the AI settings page (docs/roadmap/sms-ai-replies.md): Answer
// texts among the settings every receptionist shares, and each receptionist's
// switch for its own texts and SMS instructions among its own, where the
// deployment answers texts.

const telemetryRef = vi.hoisted(() => ({ current: null as ReturnType<typeof createRecordedBrowserTelemetry> | null }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => telemetryRef.current!.telemetry }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { language: "en" }, t: (key: string, options?: { count?: number }) => options?.count !== undefined ? `${key} (${options.count})` : key }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
vi.mock("@/components/business-hours-section", () => ({
  HOURS_EDITOR_ANCHOR: "opening-hours",
  BusinessHoursSection: () => <section aria-label="hours" />,
  BookingWithoutHoursAlert: () => null,
  needsHoursForBooking: () => false,
  useBusinessHours: () => ({ data: undefined }),
}));

const clients: QueryClient[] = [];
beforeEach(() => { telemetryRef.current = createRecordedBrowserTelemetry(); testNavigation.reset("/agent"); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const ANSWER = "agent:fields.answerTexts.label";
const FRONT_DESK_ID = "00000000-0000-4000-8000-0000000000a1";
const KITSILANO_ID = "00000000-0000-4000-8000-0000000000a2";
const shared = { summary: "Clinic", summarySource: "operator", recordingNotice: true, appointmentChangePolicy: null };
const PROFILES: Record<string, Record<string, unknown>> = {
  [FRONT_DESK_ID]: { id: FRONT_DESK_ID, isDefault: true, name: "Front desk", locale: null, greeting: "Thanks for calling.", smsInstructions: null, transferNumber: null, transferMode: "on_request", bookingMode: "instant", ...shared },
  [KITSILANO_ID]: { id: KITSILANO_ID, isDefault: false, name: "Kitsilano clinic", locale: null, greeting: "Kitsilano, hello.", smsInstructions: "Sign every text with the clinic's name.", transferNumber: null, transferMode: "on_request", bookingMode: "request", ...shared },
};
const choice = (id: string, name: string, isDefault: boolean) => ({ id, name, description: "", handle: null, isDefault, status: "active", listed: true, sortOrder: isDefault ? 0 : 1, locale: null, knowledgeScope: "audience" });

type Setup = { textReplies?: boolean; mode?: "off" | "always"; canEdit?: boolean; canadianNumber?: boolean; canManageTenant?: boolean; several?: boolean; failSave?: boolean; keptWithTeam?: number; address?: string; switchedOff?: string[] };

function setup({ textReplies = true, mode = "off", canEdit = true, canadianNumber = true, canManageTenant = true, several = false, failSave = false, keptWithTeam = 0, address = "", switchedOff = [] }: Setup = {}) {
  testNavigation.search = address;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const reads: string[] = [];
  const puts: unknown[] = [];
  const patches: Array<{ url: string; body: unknown }> = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://localhost:3000");
    const path = `${url.pathname}${url.search}`;
    if (url.pathname === "/api/text-reply-settings") {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { mode: "off" | "always" } | { receptionistId: string; answers: boolean };
        puts.push(body);
        if (failSave) return Response.json({ error: "Nope." }, { status: 500 });
        if ("receptionistId" in body) return Response.json({ ...body, keptWithTeam: body.answers ? keptWithTeam : 0, canEdit: true });
        return Response.json({ mode: body.mode, keptWithTeam: body.mode === "always" ? keptWithTeam : 0, canEdit: true });
      }
      reads.push(path);
      const receptionists = [{ receptionistId: FRONT_DESK_ID, name: "Front desk", isDefault: true }, ...(several ? [{ receptionistId: KITSILANO_ID, name: "Kitsilano clinic", isDefault: false }] : [])];
      return Response.json({ mode, canEdit, canadianNumber, receptionists: receptionists.map((receptionist) => ({ ...receptionist, answers: !switchedOff.includes(receptionist.receptionistId) })) });
    }
    if (init?.method === "PATCH") {
      patches.push({ url: path, body: JSON.parse(String(init.body)) });
      return Response.json({ profile: {} });
    }
    reads.push(path);
    if (url.pathname === "/api/receptionists/choices") return Response.json({ receptionists: several ? [choice(FRONT_DESK_ID, "Front desk", true), choice(KITSILANO_ID, "Kitsilano clinic", false)] : [] });
    if (url.pathname === "/api/translation-settings") return Response.json({ locale: null, canEdit: canManageTenant });
    const profile = PROFILES[url.searchParams.get("receptionist") ?? FRONT_DESK_ID];
    return Response.json({ business: { defaultLocale: "en", timezone: "America/Toronto" }, profile, ownHours: false });
  }));
  render(<QueryClientProvider client={client}><AgentBasicSettingsPage businessId="business" canManageTenant={canManageTenant} textReplies={textReplies} /></QueryClientProvider>);
  return { reads, puts, patches };
}

const answerSwitch = async () => await screen.findByRole("switch", { name: ANSWER });

describe("Answer texts on AI settings", () => {
  it("isn't on the page, and isn't asked for, where the deployment doesn't answer texts", async () => {
    const { reads } = setup({ textReplies: false });
    await screen.findByRole("combobox", { name: "agent:fields.defaultLocale.label" });
    expect(screen.queryByRole("switch", { name: ANSWER })).toBeNull();
    expect(screen.queryByText("agent:fields.smsInstructions.label")).toBeNull();
    expect(screen.queryByRole("heading", { name: "agent:texts.title" })).toBeNull();
    expect(reads.some((path) => path.startsWith("/api/text-reply-settings"))).toBe(false);
  });

  it("has a Texts section with Answer texts and the SMS instructions, right after the defaults, with one receptionist", async () => {
    setup();
    const toggle = await answerSwitch();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    const texts = screen.getByRole("heading", { name: "agent:texts.title", level: 2 }).closest("section")!;
    expect(within(texts).getByRole("switch", { name: ANSWER })).toBe(toggle);
    expect(within(texts).getByText("agent:fields.smsInstructions.label")).toBeTruthy();
    const defaults = screen.getByRole("heading", { name: "agent:fields.defaults.title" }).closest("section")!;
    const booking = screen.getByRole("heading", { name: "agent:booking.title" }).closest("section")!;
    expect(defaults.compareDocumentPosition(texts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(texts.compareDocumentPosition(booking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows Answer texts among the shared settings, and each receptionist's SMS instructions among its own, with several", async () => {
    setup({ several: true });
    const toggle = await answerSwitch();
    const own = screen.getByRole("region", { name: "agent:receptionists.own.title" });
    const sharedPart = screen.getByRole("region", { name: "agent:receptionists.shared.title" });
    expect(within(sharedPart).getByRole("switch", { name: ANSWER })).toBe(toggle);
    expect(within(own).getByText("agent:fields.smsInstructions.label")).toBeTruthy();
    expect(within(sharedPart).queryByText("agent:fields.smsInstructions.label")).toBeNull();
    expect(screen.queryByRole("heading", { name: "agent:texts.title" })).toBeNull();
  });

  it("turns it on and off for the business, says how many conversations stay with the team, and records each save", async () => {
    const { puts } = setup({ keptWithTeam: 2 });
    const user = userEvent.setup();
    const toggle = await answerSwitch();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ mode: "always" }]));
    expect(await screen.findByText("agent:fields.answerTexts.keptWithTeam (2)")).toBeTruthy();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ mode: "always" }, { mode: "off" }]));
    expect(await screen.findByText("agent:actions.saved")).toBeTruthy();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    telemetryRef.current!.expectEvent("web.agent.settings_saved", { businessId: "business", setting: "text_replies" });
  });

  it("stays off, and says why, for a business that doesn't text from a Canadian local number of its own", async () => {
    setup({ canadianNumber: false });
    const toggle = await answerSwitch();
    expect(await screen.findByText("agent:fields.answerTexts.noCanadianNumber")).toBeTruthy();
    expect(screen.getByRole("link", { name: "agent:fields.answerTexts.phoneNumberLink" }).getAttribute("href")).toBe("/settings/phone-number");
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(toggle.hasAttribute("data-disabled")).toBe(true);
  });

  it("can still be turned off where it's on without a Canadian number", async () => {
    const { puts } = setup({ mode: "always", canadianNumber: false });
    const user = userEvent.setup();
    const toggle = await answerSwitch();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ mode: "off" }]));
  });

  it("puts the switch back when the save fails", async () => {
    setup({ failSave: true });
    const user = userEvent.setup();
    const toggle = await answerSwitch();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("agent:actions.saveFailed"));
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(telemetryRef.current!.events.some((event) => event.name === "web.agent.settings_saved")).toBe(false);
  });

  it("can't be changed by people who don't manage the business", async () => {
    setup({ canManageTenant: false, canEdit: false, mode: "always" });
    const toggle = await answerSwitch();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(toggle.hasAttribute("data-disabled")).toBe(true);
  });
});

describe("SMS instructions on AI settings", () => {
  const instructionsItem = () => screen.getByText("agent:fields.smsInstructions.label").closest("[data-slot=item]") as HTMLElement;

  it("shows today's default for a receptionist without its own, and a receptionist's own where it has them", async () => {
    setup({ several: true });
    await waitFor(() => expect(within(instructionsItem()).getByTestId("saved-text").textContent).toBe("agent:fields.smsInstructions.default"));
    cleanup();
    setup({ several: true, address: `receptionist=${KITSILANO_ID}` });
    await waitFor(() => expect(within(instructionsItem()).getByTestId("saved-text").textContent).toBe("Sign every text with the clinic's name."));
  });

  it("saves them to the receptionist shown, and an emptied field goes back to the default", async () => {
    const { patches } = setup({ several: true, address: `receptionist=${KITSILANO_ID}` });
    const user = userEvent.setup();
    await waitFor(() => expect(within(instructionsItem()).getByTestId("saved-text").textContent).toBe("Sign every text with the clinic's name."));
    const edit = () => within(instructionsItem()).getByRole("button", { name: "agent:actions.editField" });
    await waitFor(() => expect(edit().hasAttribute("disabled")).toBe(false));
    await user.click(edit());
    const field = await screen.findByPlaceholderText("agent:fields.smsInstructions.placeholder");
    expect(screen.getByText("agent:fields.smsInstructions.emptyHint")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "Answer in French first.");
    await user.click(screen.getByRole("button", { name: "agent:actions.save" }));
    await waitFor(() => expect(patches).toHaveLength(1));
    await waitFor(() => expect(screen.queryByPlaceholderText("agent:fields.smsInstructions.placeholder")).toBeNull());
    await user.click(edit());
    await user.clear(await screen.findByPlaceholderText("agent:fields.smsInstructions.placeholder"));
    await user.click(screen.getByRole("button", { name: "agent:actions.save" }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches).toEqual([
      { url: `/api/agent?businessId=business&receptionist=${KITSILANO_ID}`, body: { businessId: "business", smsInstructions: "Answer in French first." } },
      { url: `/api/agent?businessId=business&receptionist=${KITSILANO_ID}`, body: { businessId: "business", smsInstructions: null } },
    ]);
    telemetryRef.current!.expectEvent("web.agent.settings_saved", { businessId: "business", setting: "sms_instructions" });
  });

  it("can't be edited by people who don't manage the business", async () => {
    setup({ canManageTenant: false, canEdit: false });
    await waitFor(() => expect(within(instructionsItem()).getByTestId("saved-text")).toBeTruthy());
    expect(within(instructionsItem()).getByRole("button", { name: "agent:actions.editField" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("Answer its texts on AI settings", () => {
  const ITS = "agent:fields.receptionistTexts.label";
  const itsSwitch = async () => await screen.findByRole("switch", { name: ITS });

  it("is among each receptionist's own settings with several, showing the one chosen", async () => {
    setup({ several: true, mode: "always", switchedOff: [KITSILANO_ID] });
    const toggle = await itsSwitch();
    expect(within(screen.getByRole("region", { name: "agent:receptionists.own.title" })).getByRole("switch", { name: ITS })).toBe(toggle);
    expect(within(screen.getByRole("region", { name: "agent:receptionists.shared.title" })).queryByRole("switch", { name: ITS })).toBeNull();
    // The default receptionist answers.
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    cleanup();
    setup({ several: true, mode: "always", switchedOff: [KITSILANO_ID], address: `receptionist=${KITSILANO_ID}` });
    const kitsilano = await itsSwitch();
    await waitFor(() => expect(kitsilano.getAttribute("aria-checked")).toBe("false"));
    await waitFor(() => expect(kitsilano.hasAttribute("data-disabled")).toBe(false));
  });

  it("switches the receptionist shown, says how many conversations stay with the team, and records each save", async () => {
    const { puts } = setup({ several: true, mode: "always", switchedOff: [KITSILANO_ID], keptWithTeam: 3, address: `receptionist=${KITSILANO_ID}` });
    const user = userEvent.setup();
    const toggle = await itsSwitch();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ receptionistId: KITSILANO_ID, answers: true }]));
    expect(await screen.findByText("agent:fields.answerTexts.keptWithTeam (3)")).toBeTruthy();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ receptionistId: KITSILANO_ID, answers: true }, { receptionistId: KITSILANO_ID, answers: false }]));
    expect(await screen.findByText("agent:actions.saved")).toBeTruthy();
    telemetryRef.current!.expectEvent("web.agent.settings_saved", { businessId: "business", setting: "receptionist_texts" });
  });

  it("says the team answers every text while the business's Answer texts is off, and still saves", async () => {
    const { puts } = setup({ several: true, mode: "off" });
    const user = userEvent.setup();
    const toggle = await itsSwitch();
    expect(await screen.findByText("agent:fields.receptionistTexts.businessOff")).toBeTruthy();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ receptionistId: FRONT_DESK_ID, answers: false }]));
  });

  it("shows with one receptionist only while its texts are switched off, and stays once switched back on", async () => {
    setup({ mode: "always" });
    await answerSwitch();
    expect(screen.queryByRole("switch", { name: ITS })).toBeNull();
    cleanup();
    const { puts } = setup({ mode: "always", switchedOff: [FRONT_DESK_ID] });
    const user = userEvent.setup();
    const toggle = await itsSwitch();
    expect(within(screen.getByRole("heading", { name: "agent:texts.title", level: 2 }).closest("section")!).getByRole("switch", { name: ITS })).toBe(toggle);
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(puts).toEqual([{ receptionistId: FRONT_DESK_ID, answers: true }]));
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByRole("switch", { name: ITS })).toBe(toggle);
  });

  it("puts the switch back when the save fails", async () => {
    setup({ several: true, mode: "always", failSave: true });
    const user = userEvent.setup();
    const toggle = await itsSwitch();
    await waitFor(() => expect(toggle.hasAttribute("data-disabled")).toBe(false));
    await user.click(toggle);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("agent:actions.saveFailed"));
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  });

  it("can't be changed by people who don't manage the business", async () => {
    setup({ several: true, mode: "always", canManageTenant: false, canEdit: false });
    const toggle = await itsSwitch();
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(toggle.hasAttribute("data-disabled")).toBe(true);
  });
});
