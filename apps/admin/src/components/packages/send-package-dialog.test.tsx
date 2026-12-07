// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

import en from "../../../public/locales/en/packages.json";
import type { PackageRow } from "./package-queries";
import { SendPackageButton, type SendPackageTarget } from "./send-package-dialog";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const row = (values: Partial<PackageRow>): PackageRow => ({
  id: "p1", name: "Move-in package", offerWhen: "", status: "active", audience: "all", receptionistIds: [], itemCount: 2, sentThisMonth: 0, everSent: false, createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", archivedAt: null, ...values,
});
const contact: SendPackageTarget = { kind: "contact", contactId: "k1", email: "jane@example.com", name: "Jane Doe" };

async function setup({ target = contact, packages = [row({}), row({ id: "p2", name: "Price list", status: "draft" }), row({ id: "p3", name: "Parking rules", status: "paused" })], respond = undefined as Response | undefined, listFailures = 0 } = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  let failuresLeft = listFailures;
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") return respond ?? Response.json({ sentTo: "j•••@example.com", deliveryId: "d9" });
    if (failuresLeft > 0) { failuresLeft -= 1; return Response.json({ error: "Database unavailable" }, { status: 503 }); }
    return Response.json({ packages, usage: { limits: { plan: "pro", packages: 25, storageBytes: null, emailsPerMonth: 1000, retentionDays: 365 }, packages: 3, storageBytes: 0, emailsThisMonth: 0 } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><SendPackageButton businessId="maple" target={() => target} /></QueryClientProvider></I18nextProvider>);
  await userEvent.click(screen.getByRole("button", { name: en.send.action }));
  const dialog = await screen.findByRole("dialog");
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
  return { dialog, posts };
}

describe("the team's Send a package", () => {
  it("says when the packages couldn't be loaded, sends nothing, and loads them again", async () => {
    const { dialog, posts } = await setup({ listFailures: 1 });
    expect(await within(dialog).findByText(en.send.packagesUnavailable)).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: en.send.submit }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: en.send.retry }));
    await within(dialog).findByRole("option", { name: "Move-in package" });
    expect(within(dialog).queryByText(en.send.packagesUnavailable)).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it("offers only the packages that are on, starts from the contact's address and first name, and sends for the contact", async () => {
    const { dialog, posts } = await setup();
    const select = within(dialog).getByRole("combobox", { name: en.send.package });
    await within(dialog).findByRole("option", { name: "Move-in package" });
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([en.send.choosePackage, "Move-in package"]);
    expect((within(dialog).getByRole("textbox", { name: en.send.email }) as HTMLInputElement).value).toBe("jane@example.com");
    expect((within(dialog).getByLabelText(en.send.firstName) as HTMLInputElement).value).toBe("Jane");

    await userEvent.click(within(dialog).getByRole("button", { name: en.send.submit }));
    expect(within(dialog).getByText(en.send.packageMissing)).toBeTruthy();
    expect(posts()).toHaveLength(0);

    await userEvent.selectOptions(select, "p1");
    await userEvent.clear(within(dialog).getByLabelText(en.send.firstName));
    await userEvent.click(within(dialog).getByRole("button", { name: en.send.submit }));
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![0]).toBe("/api/package-deliveries?businessId=maple");
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ packageId: "p1", email: "jane@example.com", firstName: null, contactId: "k1" });
    expect(toast.success).toHaveBeenCalledWith("The package is on its way to j•••@example.com.");
  });

  it("puts a red asterisk after the package and the address, which a screen reader hears as required, and none after the first name", async () => {
    const { dialog } = await setup();
    expect(within(dialog).getByTestId("required-note").textContent).toBe(en.fields.requiredNote);
    // Found by the names a screen reader gives, which leave the drawn asterisk out.
    for (const field of [within(dialog).getByRole("combobox", { name: en.send.package }), within(dialog).getByRole("textbox", { name: en.send.email })] as HTMLInputElement[]) {
      expect(field.getAttribute("aria-required")).toBe("true");
      expect(field.labels?.[0]?.textContent).toMatch(/^[^*]+\*$/);
    }
    const firstName = within(dialog).getByLabelText(en.send.firstName) as HTMLInputElement;
    expect(firstName.getAttribute("aria-required")).toBeNull();
  });

  it("sends from a call for the call, and checks the address and the name before sending", async () => {
    const { dialog, posts } = await setup({ target: { kind: "call", callId: "c1", email: null, name: "Dr. Sam" } });
    // A first word that isn't a name isn't offered as one.
    expect((within(dialog).getByLabelText(en.send.firstName) as HTMLInputElement).value).toBe("");
    await userEvent.selectOptions(await within(dialog).findByRole("combobox", { name: en.send.package }), "p1");
    await userEvent.type(within(dialog).getByRole("textbox", { name: en.send.email }), "sam at example");
    await userEvent.type(within(dialog).getByLabelText(en.send.firstName), "Sam 2");
    await userEvent.click(within(dialog).getByRole("button", { name: en.send.submit }));
    expect(within(dialog).getByText(en.send.emailInvalid)).toBeTruthy();
    expect(within(dialog).getByText(en.send.firstNameInvalid)).toBeTruthy();
    expect(posts()).toHaveLength(0);

    await userEvent.clear(within(dialog).getByRole("textbox", { name: en.send.email }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: en.send.email }), "sam@example.com");
    await userEvent.clear(within(dialog).getByLabelText(en.send.firstName));
    await userEvent.type(within(dialog).getByLabelText(en.send.firstName), "Sam");
    await userEvent.click(within(dialog).getByRole("button", { name: en.send.submit }));
    expect(JSON.parse(String(posts()[0]![1]!.body))).toEqual({ packageId: "p1", email: "sam@example.com", firstName: "Sam", callId: "c1" });
  });

  it("says when no package is on, and says in the person's words why a send was refused", async () => {
    const { dialog } = await setup({ packages: [row({ status: "draft" })] });
    expect(await within(dialog).findByText(en.send.noPackages)).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: en.send.openPackages }).getAttribute("href")).toBe("/agent/packages");
    expect((within(dialog).getByRole("button", { name: en.send.submit }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    const refused = await setup({ respond: Response.json({ error: "Package emails are paused for this business.", code: "info_package_paused" }, { status: 409 }) });
    await userEvent.selectOptions(await within(refused.dialog).findByRole("combobox", { name: en.send.package }), "p1");
    await userEvent.click(within(refused.dialog).getByRole("button", { name: en.send.submit }));
    expect(toast.error).toHaveBeenCalledWith(en.errors.sendingPaused);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
