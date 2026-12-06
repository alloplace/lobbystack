// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import agent from "../../../public/locales/en/agent.json";
import en from "../../../public/locales/en/packages.json";
import type { Business } from "@/hooks/use-active-business";
import { LivePackageSentSurface } from "./live-package-sent-surface";
import type { PackageDelivery } from "./package-queries";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/agent/packages/sent" }));

const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const owner: Business = { businessId: "maple", name: "Maple Strata", slug: "maple", role: "business_owner", active: true, timezone: "America/Vancouver" };
const delivery = (values: Partial<PackageDelivery>): PackageDelivery => ({
  id: "d1", createdAt: "2026-12-06T18:30:00.000Z", sentAt: "2026-12-06T18:30:05.000Z", packageId: "p1", packageName: "Move-in package", recipientEmail: "jane@example.com", firstName: "Jane",
  channel: "call", request: "asked", status: "delivered", statusReason: null, callId: "c1", conversationId: "v1", downloads: 2, linkState: "on", linkExpiresAt: "2027-01-05T18:30:00.000Z", ...values,
});

async function setup({ business = owner, pages = [{ deliveries: [delivery({})], nextCursor: null as string | null }], respond = undefined as Response | undefined } = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en, agent } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [business] });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return respond ?? Response.json({ sentTo: "j•••@example.com", deliveryId: "d2" });
    const cursor = new URL(url, "http://localhost").searchParams.get("cursor");
    const page = cursor ? pages[1]! : pages[0]!;
    return Response.json({ ...page, retentionDays: 365 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageSentSurface /></QueryClientProvider></I18nextProvider>);
  await screen.findByText("Sends are kept for 365 days.", { exact: false });
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
  return { posts, fetchMock };
}

describe("the Sent log", () => {
  it("shows who got which package from which call, whether it arrived, and its downloads", async () => {
    await setup();
    const row = screen.getByText("jane@example.com").closest("tr")!;
    expect(within(row).getByRole("link", { name: "Move-in package" }).getAttribute("href")).toBe("/agent/packages/p1");
    expect(within(row).getByRole("link", { name: en.sent.channel.call }).getAttribute("href")).toBe("/calls/c1");
    expect(within(row).getByText(en.sent.request.asked)).toBeTruthy();
    expect(within(row).getByText(en.sent.status.delivered)).toBeTruthy();
    expect(within(row).getByText("2 downloads")).toBeTruthy();
    // In the business's time zone: Vancouver is seven hours behind UTC all year.
    expect(within(row).getByText("Dec 6, 2026, 11:30 AM")).toBeTruthy();
  });

  it("tells a bounce for good from a passing one, and an email the service held back from an unsubscribe", async () => {
    await setup({ pages: [{ deliveries: [
      delivery({ id: "d1", status: "bounced", statusReason: "permanent" }),
      delivery({ id: "d2", status: "bounced", statusReason: "transient" }),
      delivery({ id: "d3", status: "suppressed", statusReason: "provider_suppressed" }),
      delivery({ id: "d4", status: "suppressed", statusReason: "unsubscribed" }),
      delivery({ id: "d5", status: "complained" }),
    ], nextCursor: null }] });
    const badge = (id: string) => within(document.querySelector(`[data-delivery="${id}"]`) as HTMLElement).getByText(/Bounced|Not sent|Marked as spam/);
    expect(badge("d1").getAttribute("title")).toBe("The address doesn't take mail, so no package goes to it again.");
    expect(badge("d2").getAttribute("title")).toBe("The mailbox turned it away for now, such as when it is full.");
    expect(badge("d3").textContent).toBe("Not sent: bounced before");
    expect(badge("d4").textContent).toBe("Not sent: unsubscribed");
    expect(badge("d5").textContent).toBe("Marked as spam");
  });

  it("sends a package again only after the person confirms, and says so", async () => {
    const { posts } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "More options for the email to jane@example.com" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.resend }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Send Move-in package again?")).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: en.sent.resendDialog.confirm }));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![0]).toBe("/api/package-deliveries/d1?businessId=maple");
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ action: "resend" });
    expect(toast.success).toHaveBeenCalledWith(en.toast.resent);
  });

  it("says in the person's words why a send again was refused", async () => {
    await setup({ respond: Response.json({ error: "This address unsubscribed.", code: "info_package_unsubscribed" }, { status: 409 }) });
    await userEvent.click(screen.getByRole("button", { name: "More options for the email to jane@example.com" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.resend }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: en.sent.resendDialog.confirm }));
    expect(toast.error).toHaveBeenCalledWith(en.errors.unsubscribed);
  });

  it("offers no send again for a test, no turning off a link that is already off, and nothing to a viewer", async () => {
    await setup({ pages: [{ deliveries: [delivery({ id: "t1", request: "test", channel: "dashboard", callId: null, conversationId: null, linkState: "off", recipientEmail: "robin@example.com", firstName: null })], nextCursor: null }] });
    expect(screen.queryByRole("button", { name: "More options for the email to robin@example.com" })).toBeNull();
    expect(screen.getByText(en.sent.linkOff)).toBeTruthy();
    cleanup();
    await setup({ business: { ...owner, role: "viewer" } });
    expect(screen.queryByRole("button", { name: /More options/ })).toBeNull();
  });

  it("loads the next page on Show more", async () => {
    const { fetchMock } = await setup({ pages: [{ deliveries: [delivery({})], nextCursor: "page2" }, { deliveries: [delivery({ id: "d0", recipientEmail: "sam@example.com" })], nextCursor: null }] });
    await userEvent.click(screen.getByRole("button", { name: en.sent.more }));
    expect(await screen.findByText("sam@example.com")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("cursor=page2"))).toBe(true);
    expect(screen.queryByRole("button", { name: en.sent.more })).toBeNull();
  });
});
