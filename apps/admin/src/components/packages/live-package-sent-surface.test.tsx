// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
import { packageExportToday } from "./package-sent-export";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const saveFile = vi.hoisted(() => vi.fn<(blob: Blob, fileName: string) => void>());
vi.mock("@/lib/qr-code-files", async (original) => ({ ...(await original<typeof import("@/lib/qr-code-files")>()), saveFile }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/agent/packages/sent" }));

const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const owner: Business = { businessId: "maple", name: "Maple Strata", slug: "maple", role: "business_owner", active: true, timezone: "America/Vancouver" };
const delivery = (values: Partial<PackageDelivery>): PackageDelivery => ({
  id: "d1", createdAt: "2026-12-06T18:30:00.000Z", sentAt: "2026-12-06T18:30:05.000Z", packageId: "p1", packageName: "Move-in package", recipientEmail: "jane@example.com", firstName: "Jane",
  channel: "call", request: "asked", status: "delivered", statusReason: null, callId: "c1", conversationId: "v1", downloads: 2, linkState: "on", linkExpiresAt: "2027-01-05T18:30:00.000Z", ...values,
});

async function setup({ business = owner, pages = [{ deliveries: [delivery({})], nextCursor: null as string | null }], requests = [] as PackageDelivery[], respond = undefined as Response | undefined, textReplies = false } = {}) {
  const i18n = createInstance();
  // As the dashboard's own i18n does (src/i18n.ts): React escapes what it shows, and a file's words aren't HTML.
  await i18n.init({ lng: "en", defaultNS: "packages", interpolation: { escapeValue: false }, resources: { en: { packages: en, agent } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [business] });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return respond ?? Response.json({ sentTo: "j•••@example.com", deliveryId: "d2" });
    const query = new URL(url, "http://localhost").searchParams;
    if (query.get("status") === "requested") return Response.json({ deliveries: requests.slice(0, Number(query.get("limit") ?? 50)), nextCursor: null, retentionDays: 365, waiting: requests.length });
    const page = query.get("cursor") ? pages[1]! : pages[0]!;
    return Response.json({ ...page, retentionDays: 365, waiting: requests.length });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageSentSurface textReplies={textReplies} /></QueryClientProvider></I18nextProvider>);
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

  it("shows a link a website chat shared, with no address, offers to turn it off and never to send it again, and filters the links", async () => {
    const link = delivery({ id: "l1", status: "shared", sentAt: null, channel: "chat", callId: null, conversationId: "v2", recipientEmail: null, firstName: null, downloads: 1 });
    const { posts, fetchMock } = await setup({ pages: [{ deliveries: [link, delivery({})], nextCursor: null }] });
    const row = within(document.querySelector('[data-delivery="l1"]') as HTMLElement);
    expect(row.getByText(en.sent.status.shared)).toBeTruthy();
    expect(row.getByText(en.sent.linkInChat)).toBeTruthy();
    expect(row.getByText("1 download")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "More options for the Move-in package link" }));
    expect(screen.queryByRole("menuitem", { name: en.sent.resend })).toBeNull();
    await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.turnLinkOff }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en.sent.linkOffDialog.descriptionChat)).toBeTruthy();
    expect(posts()).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole("button", { name: en.sent.linkOffDialog.confirm }));
    expect(posts()[0]![0]).toBe("/api/package-deliveries/l1?businessId=maple");
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ action: "turnLinkOff" });
    expect(toast.success).toHaveBeenCalledWith(en.toast.linkOffChat);

    await userEvent.selectOptions(screen.getByLabelText(en.page.view), "shared");
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => new URL(String(url), "http://localhost").searchParams.get("status") === "shared")).toBe(true));
  });

  it("shows a link the receptionist texted as sent by text, and asks about the text's link before turning it off", async () => {
    const texted = delivery({ id: "x1", status: "shared", sentAt: null, channel: "text", callId: null, conversationId: "v3", recipientEmail: null, firstName: null, downloads: 0 });
    const { posts } = await setup({ pages: [{ deliveries: [texted], nextCursor: null }], textReplies: true });
    const row = within(document.querySelector('[data-delivery="x1"]') as HTMLElement);
    expect(row.getByText(en.sent.channel.text)).toBeTruthy();
    expect(row.queryByRole("link", { name: en.sent.channel.text })).toBeNull();
    expect(row.getByText(en.sent.linkInText)).toBeTruthy();
    expect(row.queryByText(en.sent.linkInChat)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "More options for the Move-in package link" }));
    expect(screen.queryByRole("menuitem", { name: en.sent.resend })).toBeNull();
    await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.turnLinkOff }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(en.sent.linkOffDialog.descriptionText)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en.sent.linkOffDialog.confirm }));
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ action: "turnLinkOff" });
  });

  it("names texts beside chats and calls only where the receptionist can answer texts", async () => {
    const none = [{ deliveries: [] as PackageDelivery[], nextCursor: null as string | null }];
    await setup({ pages: none, textReplies: true });
    expect(screen.getByText(en.sent.introWithTexts.replace("{{days}}", "365"))).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText(en.page.view), screen.getByRole("option", { name: en.sent.filter.sharedWithTexts }));
    expect(await screen.findByText(en.sent.emptyLinksWithTexts)).toBeTruthy();
    cleanup();

    await setup({ pages: none });
    expect(screen.getByText(en.sent.intro.replace("{{days}}", "365"))).toBeTruthy();
    expect(screen.queryByRole("option", { name: en.sent.filter.sharedWithTexts })).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText(en.page.view), screen.getByRole("option", { name: en.sent.filter.shared }));
    expect(await screen.findByText(en.sent.emptyLinks)).toBeTruthy();
  });

  it("loads the next page on Show more", async () => {
    const { fetchMock } = await setup({ pages: [{ deliveries: [delivery({})], nextCursor: "page2" }, { deliveries: [delivery({ id: "d0", recipientEmail: "sam@example.com" })], nextCursor: null }] });
    await userEvent.click(screen.getByRole("button", { name: en.sent.more }));
    expect(await screen.findByText("sam@example.com")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("cursor=page2"))).toBe(true);
    expect(screen.queryByRole("button", { name: en.sent.more })).toBeNull();
  });

  describe("requests that weren't sent", () => {
    const heard = delivery({ id: "r1", status: "requested", sentAt: null, recipientEmail: "jo@example.com", firstName: "Jo", downloads: 0, linkState: "expired" });
    const unclear = delivery({ id: "r2", status: "requested", sentAt: null, packageName: "Price list", recipientEmail: null, firstName: null, downloads: 0 });
    const withRequests = { pages: [{ deliveries: [heard, unclear, delivery({})], nextCursor: null }], requests: [heard, unclear] };

    it("show as waiting for the team, with the address heard on the call or none, and the Sent tab counts them", async () => {
      await setup(withRequests);
      const row = (id: string) => within(document.querySelector(`[data-delivery="${id}"]`) as HTMLElement);
      expect(row("r1").getByText(en.sent.status.requested)).toBeTruthy();
      expect(row("r1").getByText(en.sent.heardOnCall)).toBeTruthy();
      expect(row("r1").getByText("—")).toBeTruthy();
      // A request has no link yet, so an old one doesn't read "Link expired".
      expect(row("r1").queryByText(en.sent.linkExpired)).toBeNull();
      expect(row("r2").getByText(en.sent.noAddress)).toBeTruthy();
      expect(await screen.findByText("2 requests wait for the team")).toBeTruthy();
    });

    it("send from the dialog with the address the team checked, which replaces the request", async () => {
      const { posts } = await setup(withRequests);
      await userEvent.click(screen.getByRole("button", { name: "Options for the request for Move-in package" }));
      expect(screen.queryByRole("menuitem", { name: en.sent.resend })).toBeNull();
      await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.sendRequest }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Send Move-in package")).toBeTruthy();
      expect(within(dialog).getByText(en.send.emailHeard)).toBeTruthy();
      const email = within(dialog).getByRole("textbox", { name: en.send.email });
      expect((email as HTMLInputElement).value).toBe("jo@example.com");
      await userEvent.clear(email);
      await userEvent.type(email, "jo@maple.example");
      await userEvent.click(within(dialog).getByRole("button", { name: en.send.submit }));
      expect(posts()).toHaveLength(1);
      expect(posts()[0]![0]).toBe("/api/package-deliveries?businessId=maple");
      expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ requestId: "r1", email: "jo@maple.example", firstName: "Jo" });
      expect(toast.success).toHaveBeenCalledWith("The package is on its way to j•••@example.com.");
    });

    it("are dismissed only after the person confirms", async () => {
      const { posts } = await setup(withRequests);
      await userEvent.click(screen.getByRole("button", { name: "Options for the request for Price list" }));
      await userEvent.click(await screen.findByRole("menuitem", { name: en.sent.dismiss }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText("Dismiss the request for Price list?")).toBeTruthy();
      expect(posts()).toHaveLength(0);
      await userEvent.click(within(dialog).getByRole("button", { name: en.sent.dismissDialog.confirm }));
      expect(posts()[0]![0]).toBe("/api/package-deliveries/r2?businessId=maple");
      expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ action: "dismiss" });
      expect(toast.success).toHaveBeenCalledWith(en.toast.dismissed);
    });

    it("show alone with the filter", async () => {
      const { fetchMock } = await setup(withRequests);
      await userEvent.selectOptions(screen.getByLabelText(en.page.view), "requested");
      await waitFor(() => expect(document.querySelector('[data-delivery="d1"]')).toBeNull());
      expect(fetchMock.mock.calls.some(([url]) => { const query = new URL(String(url), "http://localhost").searchParams; return query.get("status") === "requested" && !query.has("limit"); })).toBe(true);
      expect(screen.getByRole("option", { name: "Waiting for the team (2)" })).toBeTruthy();
    });
  });

  describe("Export CSV", () => {
    /** The file saved last: its name and type, its first bytes, and its lines with Intl's narrow spaces as plain ones. */
    const saved = async () => {
      const [blob, name] = saveFile.mock.calls.at(-1)!;
      return { name, type: blob.type, start: [...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)], lines: (await blob.text()).split("\r\n").map((line) => line.replace(/[\u202f\u00a0]/g, " ")) };
    };
    const exporting = () => screen.getByRole("button", { name: en.sent.export.button }) as HTMLButtonElement;
    const heading = "Date (America/Vancouver),Date (UTC),Package,Email,First name,From,Request,Status,Reason,Downloads,Link,Call ID,Chat ID";

    it("saves the rows under the filter shown as a CSV file, in the business's time and the dashboard's words", async () => {
      const request = delivery({ id: "r1", status: "requested", sentAt: null, recipientEmail: null, firstName: null, downloads: 0, conversationId: null });
      const { fetchMock } = await setup({ requests: [request] });
      await userEvent.click(exporting());
      await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
      const query = new URL(String(fetchMock.mock.calls.at(-1)![0]), "http://localhost").searchParams;
      expect([query.get("limit"), query.get("status"), query.get("cursor")]).toEqual(["100", null, null]);
      const file = await saved();
      expect(file.name).toBe(`package-emails-${packageExportToday("America/Vancouver")}.csv`);
      expect(file.type).toBe("text/csv;charset=utf-8");
      // The mark that tells Excel the file is UTF-8, which reading it as text takes off.
      expect(file.start).toEqual([0xef, 0xbb, 0xbf]);
      expect(file.lines).toEqual([heading, '"Dec 6, 2026, 11:30 AM",2026-12-06T18:30:05.000Z,Move-in package,jane@example.com,Jane,Call,Asked for it,Delivered,,2,On,c1,v1', ""]);

      // The requests alone, once the filter shows them alone.
      await userEvent.selectOptions(screen.getByLabelText(en.page.view), "requested");
      await waitFor(() => expect(document.querySelector('[data-delivery="d1"]')).toBeNull());
      await waitFor(() => expect(exporting().disabled).toBe(false));
      await userEvent.click(exporting());
      await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2));
      const requested = await saved();
      expect(requested.name).toBe(`package-requests-${packageExportToday("America/Vancouver")}.csv`);
      expect(requested.lines).toEqual([heading, '"Dec 6, 2026, 11:30 AM",2026-12-06T18:30:00.000Z,Move-in package,,,Call,Asked for it,Waiting for the team,,,,c1,', ""]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.warning).not.toHaveBeenCalled();
    });

    it("says so, and saves nothing, when a page of the log can't be read", async () => {
      await setup();
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Boom." }, { status: 500 })));
      await userEvent.click(exporting());
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.sent.export.failed));
      expect(saveFile).not.toHaveBeenCalled();
      await waitFor(() => expect(exporting().disabled).toBe(false));
    });

    it("has nothing to save while the log is empty, and is there for a viewer too", async () => {
      await setup({ pages: [{ deliveries: [], nextCursor: null }] });
      expect(exporting().disabled).toBe(true);
      cleanup();
      await setup({ business: { ...owner, role: "viewer" } });
      expect(exporting().disabled).toBe(false);
    });
  });
});
