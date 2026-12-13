// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../public/locales/en/packages.json";
import { CallPackageEmails } from "./call-package-emails";
import type { PackageDelivery } from "./package-queries";

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); });

const delivery: PackageDelivery = {
  id: "d1", createdAt: "2026-12-06T18:30:00.000Z", sentAt: "2026-12-06T18:30:05.000Z", packageId: "p1", packageName: "Move-in package", recipientEmail: "jane@example.com", firstName: "Jane",
  channel: "call", request: "asked", status: "delivered", statusReason: null, callId: "c1", conversationId: "v1", downloads: 0, linkState: "on", linkExpiresAt: "2027-01-05T18:30:00.000Z",
};

async function setup(respond: () => Response, canSend = false) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const fetchMock = vi.fn(async () => respond());
  vi.stubGlobal("fetch", fetchMock);
  const { container } = render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><CallPackageEmails businessId="maple" callId="c1" canSend={canSend} /></QueryClientProvider></I18nextProvider>);
  return { container, fetchMock };
}

describe("a call's package emails", () => {
  it("lists each package the call emailed, to whom and whether it arrived, with the Sent tab a click away", async () => {
    const { fetchMock } = await setup(() => Response.json({ deliveries: [delivery, { ...delivery, id: "d2", packageName: "Price list", status: "bounced" }], nextCursor: null, retentionDays: 365 }));

    expect(await screen.findByText(en.callEmails.title)).toBeTruthy();
    expect(screen.getByText("Move-in package")).toBeTruthy();
    expect(screen.getAllByText("jane@example.com")).toHaveLength(2);
    expect(screen.getByText(en.sent.status.delivered)).toBeTruthy();
    expect(screen.getByText(en.sent.status.bounced)).toBeTruthy();
    expect(screen.getByRole("link", { name: en.callEmails.openSent }).getAttribute("href")).toBe("/agent/packages/sent");
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]), "http://localhost");
    expect(url.pathname).toBe("/api/package-deliveries");
    expect(Object.fromEntries(url.searchParams)).toEqual({ businessId: "maple", callId: "c1" });
  });

  it("shows nothing for a call that emailed none, or when the list can't be read", async () => {
    for (const respond of [() => Response.json({ deliveries: [], nextCursor: null, retentionDays: 365 }), () => Response.json({ error: "Not found.", code: "not_found" }, { status: 404 })]) {
      const { container, fetchMock } = await setup(respond);
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(container.textContent).toBe("");
      cleanup();
    }
  });

  // docs/features/info-packages.md#show-a-link-during-a-website-call
  it("says a link the call showed was shown in the chat window, with no address", async () => {
    const link: PackageDelivery = { ...delivery, id: "l1", packageName: "Price list", status: "shared", recipientEmail: null, firstName: null };
    await setup(() => Response.json({ deliveries: [link], nextCursor: null, retentionDays: 365 }));
    expect(await screen.findByText("Price list")).toBeTruthy();
    expect(screen.getByText(en.sent.linkInChat)).toBeTruthy();
    expect(screen.queryByText(en.sent.noAddress)).toBeNull();
    expect(screen.getByText(en.sent.status.shared)).toBeTruthy();
  });

  it("lists a package the caller asked for and didn't get, with Send for everyone but viewers", async () => {
    const request: PackageDelivery = { ...delivery, id: "r1", packageName: "Price list", status: "requested", sentAt: null, recipientEmail: null, firstName: null };
    const page = () => Response.json({ deliveries: [request, delivery], nextCursor: null, retentionDays: 365, waiting: 1 });
    await setup(page, true);
    const row = (await screen.findByText("Price list")).parentElement!;
    expect(within(row).getByText(en.sent.status.requested)).toBeTruthy();
    expect(within(row).getByText(en.sent.noAddress)).toBeTruthy();
    // One Send: the email that went out has none.
    expect(screen.getAllByRole("button", { name: en.sent.sendRequest })).toHaveLength(1);
    await userEvent.click(within(row).getByRole("button", { name: en.sent.sendRequest }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Send Price list")).toBeTruthy();
    expect(within(dialog).getByText(en.send.emailUnclear)).toBeTruthy();
    cleanup();

    await setup(page);
    expect(await screen.findByText("Price list")).toBeTruthy();
    expect(screen.queryByRole("button", { name: en.sent.sendRequest })).toBeNull();
  });
});
