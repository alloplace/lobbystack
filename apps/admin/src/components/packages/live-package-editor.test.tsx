// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import agent from "../../../public/locales/en/agent.json";
import en from "../../../public/locales/en/packages.json";
import type { Business } from "@/hooks/use-active-business";
import { LivePackageEditor } from "./live-package-editor";
import type { PackageDetail } from "./package-queries";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/agent/packages/p1" }));
const upload = vi.hoisted(() => vi.fn<(input: { file: File }) => Promise<string>>());
vi.mock("@/lib/storage-upload", () => ({ uploadPackageFile: upload }));

const clients: QueryClient[] = [];
beforeEach(() => { vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() }); });
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

const owner: Business = { businessId: "maple", name: "Maple Strata", slug: "maple", role: "business_owner", active: true, timezone: "America/Vancouver" };
const saved = (values: Partial<PackageDetail>): PackageDetail => ({
  id: "p1", name: "Move-in package", offerWhen: "When someone asks about move-in day", status: "active", audience: "all", receptionistIds: [], itemCount: 1, sentCount: 0, createdAt: "2026-12-06T18:30:00.000Z", updatedAt: "2026-12-06T18:30:00.000Z", archivedAt: null,
  emailSubject: "Your move-in package", emailBody: "Hi {{first_name}}, here it is.", emailTranslations: {}, linkDays: 30, attachFiles: false, revision: 3,
  items: [{ id: "i1", position: 0, displayName: "Building rules", kind: "link", url: "https://maple.example/rules", file: null }], everSent: false, issues: [], ...values,
} as PackageDetail);

async function setup(found: PackageDetail, options: { patched?: Promise<void> } = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en, agent } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [owner] });
  client.setQueryData(["packages", "maple", "package", "p1"], { package: found });
  client.setQueryData(["packages", "maple", "settings"], { settings: { senderName: "Maple Strata", replyTo: "", mailingAddress: "100 Main St", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: true, suggested: { senderName: "Maple Strata", mailingAddress: "" } } });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/receptionists/choices")) return Response.json({ receptionists: [] });
    if (init?.method === "PATCH") {
      await options.patched;
      const patch = JSON.parse(String(init.body)) as Partial<PackageDetail>;
      return Response.json({ package: { ...found, ...patch, items: found.items, revision: Number(patch.revision) + 1 } });
    }
    if (init?.method === "POST") return Response.json({ sentTo: "o•••@maple.example" });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageEditor packageId="p1" /></QueryClientProvider></I18nextProvider>);
  await screen.findByTestId("package-editor");
  const sent = (method: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === method).map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init!.body)) as Record<string, unknown> }));
  // Another copy of the package arriving, as a refetch or another tab's save
  // brings one. The query tells the editor on a timer (TanStack Query's
  // notifyManager), so the act waits past it.
  const arrives = async (next: PackageDetail) => {
    await act(async () => {
      client.setQueryData(["packages", "maple", "package", "p1"], { package: next });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  return { sent, arrives };
}

const nameField = () => screen.getByLabelText(en.editor.name) as HTMLInputElement;

describe("the draft in the editor", () => {
  it("keeps what's being typed when the package is fetched again, and saves it on the newest revision when only the status moved", async () => {
    const found = saved({});
    const { sent, arrives } = await setup(found);
    await userEvent.type(nameField(), " 2027");
    // The window regains focus: the same package again, as a new object.
    await arrives({ ...found });
    expect(nameField().value).toBe("Move-in package 2027");
    // Paused in another tab: a new revision, with the same content.
    await arrives({ ...found, status: "paused", revision: 4 });
    expect(nameField().value).toBe("Move-in package 2027");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0]!.body).toMatchObject({ revision: 4, name: "Move-in package 2027" });
  });

  it("takes someone else's change when nothing waits to be saved, and otherwise saves against the copy the edits were made from", async () => {
    const found = saved({});
    const { sent, arrives } = await setup(found);
    await arrives({ ...found, name: "Move-in kit", revision: 4 });
    expect(nameField().value).toBe("Move-in kit");
    await userEvent.clear(nameField());
    await userEvent.type(nameField(), "Welcome kit");
    await arrives({ ...found, name: "Move-in kit 2", revision: 5 });
    expect(nameField().value).toBe("Welcome kit");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    // The server answers revision 4 with its conflict, rather than the edit overwriting theirs.
    expect(sent("PATCH")[0]!.body).toMatchObject({ revision: 4, name: "Welcome kit" });
  });

  it("adds a file that finishes uploading to the changes made while it uploaded", async () => {
    let finish!: (objectId: string) => void;
    upload.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
    const { sent } = await setup(saved({}));
    await userEvent.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, new File(["%PDF"], "Bylaws.pdf", { type: "application/pdf" }));
    await userEvent.type(nameField(), " 2027");
    await userEvent.type(screen.getByLabelText(en.editor.linkUrl), "https://maple.example/elevator");
    await userEvent.click(screen.getByRole("button", { name: en.editor.addLink }));
    await act(async () => { finish("o1"); });
    expect(await screen.findByDisplayValue("Bylaws")).toBeTruthy();
    expect(nameField().value).toBe("Move-in package 2027");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0]!.body).toMatchObject({
      name: "Move-in package 2027",
      items: [{ id: "i1", displayName: "Building rules" }, { url: "https://maple.example/elevator", displayName: "https://maple.example/elevator" }, { storageObjectId: "o1", displayName: "Bylaws" }],
    });
  });

  it("locks the fields while it saves, then shows what was saved", async () => {
    let answer!: () => void;
    const { sent } = await setup(saved({}), { patched: new Promise<void>((resolve) => { answer = resolve; }) });
    await userEvent.type(nameField(), " 2027");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(nameField().disabled).toBe(true);
    await act(async () => { answer(); });
    await waitFor(() => expect(nameField().disabled).toBe(false));
    expect(nameField().value).toBe("Move-in package 2027");
    expect(screen.queryByText(en.editor.unsaved)).toBeNull();
  });

  it("keeps a file whose upload finishes while a save is under way, for the next save", async () => {
    let finish!: (objectId: string) => void;
    upload.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
    let answer!: () => void;
    const { sent } = await setup(saved({}), { patched: new Promise<void>((resolve) => { answer = resolve; }) });
    await userEvent.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, new File(["%PDF"], "Bylaws.pdf", { type: "application/pdf" }));
    await userEvent.type(nameField(), " 2027");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    await act(async () => { finish("o1"); });
    await act(async () => { answer(); });
    await waitFor(() => expect(nameField().disabled).toBe(false));
    expect(nameField().value).toBe("Move-in package 2027");
    expect(screen.getByDisplayValue("Bylaws")).toBeTruthy();
    expect(screen.getAllByText(en.editor.unsaved).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(2));
    expect(sent("PATCH")[1]!.body).toMatchObject({ revision: 4, items: [{ id: "i1", displayName: "Building rules" }, { storageObjectId: "o1", displayName: "Bylaws" }] });
  });

  it("asks for a business first, rather than saying the package failed to load", async () => {
    const i18n = createInstance();
    await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en, agent } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    clients.push(client);
    client.setQueryData(["businesses"], { businesses: [] });
    render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageEditor packageId="p1" /></QueryClientProvider></I18nextProvider>);
    expect(await screen.findByText(agent.empty.description)).toBeTruthy();
    expect(screen.queryByText(en.page.unavailable)).toBeNull();
  });
});

describe("a package's email in other languages", () => {
  it("previews what someone in each language gets, and sends the test in the language shown", async () => {
    const { sent } = await setup(saved({ emailTranslations: { fr: { subject: "Votre trousse d'emménagement", body: "Bonjour {{first_name}}, la voici." } } }));
    const french = screen.getByRole("group", { name: "French" });
    expect((within(french).getByLabelText("Subject in French") as HTMLInputElement).value).toBe("Votre trousse d'emménagement");
    const preview = screen.getByTestId("package-preview");
    // The dashboard is in English, which has no text of its own: the main text.
    expect(within(preview).getByText("Your move-in package")).toBeTruthy();
    expect(within(preview).getByText(/no text of its own in English/)).toBeTruthy();

    await userEvent.selectOptions(within(preview).getByLabelText(en.editor.previewIn), "fr");
    expect(within(preview).getByText("Votre trousse d'emménagement")).toBeTruthy();
    expect(within(preview).getByText("Bonjour Jane, la voici.")).toBeTruthy();
    expect(within(preview).getByText("Votre trousse d'emménagement").closest("[lang]")?.getAttribute("lang")).toBe("fr");

    await userEvent.click(screen.getAllByRole("button", { name: en.actions.sendTest })[0]!);
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]).toMatchObject({ url: "/api/packages/p1/test?businessId=maple", body: { locale: "fr" } });
  });

  it("adds and removes a language, and saves each language's subject and text", async () => {
    const { sent } = await setup(saved({}));
    // No language of its own yet: no choice of language to preview, and the test goes in the dashboard's.
    expect(screen.queryByLabelText(en.editor.previewIn)).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.sendTest })[0]!);
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    expect(sent("POST")[0]!.body).toEqual({});

    await userEvent.click(screen.getByRole("button", { name: en.editor.addLanguage }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Spanish" }));
    const spanish = screen.getByRole("group", { name: "Spanish" });
    await userEvent.type(within(spanish).getByLabelText("Subject in Spanish"), "Su paquete de mudanza");
    await userEvent.type(within(spanish).getByLabelText("Text in Spanish"), "Hola, aquí está.");
    expect(screen.getAllByText(en.editor.unsaved).length).toBeGreaterThan(0);

    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0]!.body).toMatchObject({ revision: 3, emailTranslations: { es: { subject: "Su paquete de mudanza", body: "Hola, aquí está." } } });

    await userEvent.click(within(screen.getByRole("group", { name: "Spanish" })).getByRole("button", { name: "Remove Spanish" }));
    expect(screen.queryByRole("group", { name: "Spanish" })).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(2));
    expect(sent("PATCH")[1]!.body).toMatchObject({ emailTranslations: {} });
  });

  it("offers only the languages not added yet, and shows readers the texts without changing them", async () => {
    await setup(saved({ emailTranslations: { fr: { subject: "Objet", body: "" }, es: { subject: "Asunto", body: "" }, sr: { subject: "Naslov", body: "" }, en: { subject: "Subject", body: "" } } }));
    // All four have their own text: nothing left to add.
    expect(screen.queryByRole("button", { name: en.editor.addLanguage })).toBeNull();
    cleanup();
    clients.forEach((client) => client.clear());
    const reader = { ...owner, role: "business_viewer" } as Business;
    const i18n = createInstance();
    await i18n.init({ lng: "en", defaultNS: "packages", resources: { en: { packages: en, agent } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    clients.push(client);
    client.setQueryData(["businesses"], { businesses: [reader] });
    client.setQueryData(["packages", "maple", "package", "p1"], { package: saved({ emailTranslations: { fr: { subject: "Objet", body: "Texte" } } }) });
    render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageEditor packageId="p1" /></QueryClientProvider></I18nextProvider>);
    const french = await screen.findByRole("group", { name: "French" });
    expect((within(french).getByLabelText("Subject in French") as HTMLInputElement).disabled).toBe(true);
    expect(within(french).queryByRole("button", { name: "Remove French" })).toBeNull();
    expect(screen.queryByRole("button", { name: en.editor.addLanguage })).toBeNull();
  });
});
