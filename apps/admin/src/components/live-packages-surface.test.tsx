// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import agent from "../../public/locales/en/agent.json";
import en from "../../public/locales/en/packages.json";
import type { Business } from "@/hooks/use-active-business";
import { LivePackagesSurface } from "./live-packages-surface";
import type { PackageRow } from "./packages/package-queries";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/agent/packages" }));

const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const owner: Business = { businessId: "maple", name: "Maple Strata", slug: "maple", role: "business_owner", active: true, timezone: "America/Vancouver" };
const row = (values: Partial<PackageRow>): PackageRow => ({
  id: "p1", name: "Move-in package", offerWhen: "When someone asks about move-in day", status: "active", audience: "all", receptionistIds: [], itemCount: 2, sentThisMonth: 0, everSent: false,
  createdAt: "2026-12-06T18:30:00.000Z", updatedAt: "2026-12-06T18:30:00.000Z", archivedAt: null, ...values,
});

async function setup(rows: PackageRow[], replyTo = "office@maple.example", textReplies = false) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", interpolation: { escapeValue: false }, resources: { en: { packages: en, agent } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [owner] });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" || init?.method === "DELETE") return Response.json({});
    if (url.startsWith("/api/receptionists/choices")) return Response.json({ receptionists: [] });
    if (url.startsWith("/api/package-settings")) return Response.json({ settings: { senderName: "Maple Strata", replyTo, mailingAddress: "100 Main St", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: true, suggested: { senderName: "Maple Strata", mailingAddress: "" } } });
    return Response.json({ packages: rows, usage: { limits: { plan: "pro", packages: 10, storageBytes: 1_000_000_000, emailsPerMonth: 500, retentionDays: 365 }, packages: rows.length, storageBytes: 0, emailsThisMonth: 0 } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackagesSurface textReplies={textReplies} /></QueryClientProvider></I18nextProvider>);
  await screen.findByRole("link", { name: rows[0]!.name });
  return { client, fetchMock };
}

const menu = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: `More options for ${name}` }));
  return (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
};

describe("the Autoresponders page's list of packages", () => {
  it("says packages are given by text too only where the receptionist can answer texts", async () => {
    await setup([row({})], undefined, true);
    expect(screen.getByText(en.page.introWithTexts)).toBeTruthy();
    expect(screen.queryByText(en.page.intro)).toBeNull();
    cleanup();
    await setup([row({})]);
    expect(screen.getByText(en.page.intro)).toBeTruthy();
    expect(screen.queryByText(en.page.introWithTexts)).toBeNull();
  });

  // The server keeps a package that was sent for its history, and refuses to delete it.
  it("offers Delete only for a package that was never sent", async () => {
    await setup([row({ id: "p1", name: "Move-in package", everSent: true }), row({ id: "p2", name: "Price list", everSent: false })]);
    const sent = await menu("Move-in package");
    expect(sent).toContain(en.actions.archive);
    expect(sent).not.toContain(en.actions.delete);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryAllByRole("menuitem")).toHaveLength(0));
    expect(await menu("Price list")).toContain(en.actions.delete);
  });

  it("refreshes the package's own page too after an action from the list", async () => {
    const { client } = await setup([row({})]);
    client.setQueryData(["packages", "maple", "package", "p1"], { package: { ...row({}), revision: 3 } });
    await menu("Move-in package");
    await userEvent.click(screen.getByRole("menuitem", { name: en.actions.pause }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(client.getQueryState(["packages", "maple", "package", "p1"])?.isInvalidated).toBe(true);
  });

  it("is called Autoresponders, as its sidebar link is, and marks the new package's name with a red asterisk", async () => {
    await setup([row({})]);
    expect(agent.sections.packages.title).toBe("Autoresponders");
    expect(screen.getByRole("heading", { name: agent.sections.packages.title })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: en.page.new }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("required-note").textContent).toBe(en.fields.requiredNote);
    // Found by the name a screen reader gives, which leaves the drawn asterisk out.
    const name = within(dialog).getByRole("textbox", { name: en.editor.name }) as HTMLInputElement;
    expect(name.getAttribute("aria-required")).toBe("true");
    expect(name.labels?.[0]?.textContent).toBe(`${en.editor.name}*`);
    expect(within(dialog).getByRole("textbox", { name: en.editor.offerWhen }).getAttribute("aria-required")).toBeNull();
  });

  // The settings' card is at the bottom of the page, under the packages.
  it("says at the top, in a plain note, that the sending settings need filling in, with a link down to them, and opens with nothing in red", async () => {
    await setup([row({})], "");
    const needed = await screen.findByTestId("packages-settings-needed");
    await screen.findByTestId("package-settings");
    expect(needed.getAttribute("role")).toBe("note");
    expect(needed.className).not.toContain("destructive");
    expect(needed.textContent).toContain(en.page.settingsNeeded);
    expect(within(needed).getByRole("link", { name: en.editor.openSettings }).getAttribute("href")).toBe("#sending-settings");
    expect(document.getElementById("sending-settings")).toBeTruthy();
    // The reply-to address is empty, yet nothing is marked until Save is clicked.
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(document.querySelectorAll("[aria-invalid=true]")).toHaveLength(0);
    cleanup();
    await setup([row({})]);
    await screen.findByTestId("package-settings");
    expect(screen.queryByTestId("packages-settings-needed")).toBeNull();
  });
});
