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
import type { PackageDetail, PackageSettings } from "./package-queries";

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
  emailSubject: "Your move-in package", emailBody: "Hi {{first_name}}, here it is.", emailTranslations: {}, linkDays: 30, attachFiles: false, chatLink: true, revision: 3,
  items: [{ id: "i1", position: 0, displayName: "Building rules", kind: "link", url: "https://maple.example/rules", file: null }], everSent: false, issues: [], ...values,
} as PackageDetail);

const complete: PackageSettings = { senderName: "Maple Strata", replyTo: "office@maple.example", mailingAddress: "100 Main St", contactLine: "", privacyUrl: null, pausedAt: null, pausedReason: null, saved: true, suggested: { senderName: "Maple Strata", mailingAddress: "" } };

type SetupOptions = {
  patched?: Promise<void>;
  /** The sending settings the page starts with: complete unless changed. */
  settings?: Partial<PackageSettings>;
  /** What the server holds when the page asks again, as after another tab's change. */
  settingsLater?: Partial<PackageSettings>;
  /** The server refuses every request of this method with this code. */
  refusal?: { method: string; status: number; code: string };
  /** The deployment answers texts. */
  textReplies?: boolean;
};

async function setup(found: PackageDetail, options: SetupOptions = {}) {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "packages", interpolation: { escapeValue: false }, resources: { en: { packages: en, agent } } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: [owner] });
  client.setQueryData(["packages", "maple", "package", "p1"], { package: found });
  client.setQueryData(["packages", "maple", "settings"], { settings: { ...complete, ...options.settings } });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/receptionists/choices")) return Response.json({ receptionists: [] });
    if (options.refusal && init?.method === options.refusal.method) return Response.json({ error: "Refused.", code: options.refusal.code }, { status: options.refusal.status });
    if (url.startsWith("/api/package-settings")) return Response.json({ settings: { ...complete, ...options.settings, ...options.settingsLater } });
    if (url.startsWith("/api/packages/p1?") && !init?.method) return Response.json({ package: found });
    if (init?.method === "PATCH") {
      await options.patched;
      const patch = JSON.parse(String(init.body)) as Partial<PackageDetail>;
      return Response.json({ package: { ...found, ...patch, items: found.items, revision: Number(patch.revision) + 1 } });
    }
    if (init?.method === "POST") return Response.json({ sentTo: "o•••@maple.example" });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}><LivePackageEditor packageId="p1" textReplies={options.textReplies} /></QueryClientProvider></I18nextProvider>);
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

// By the name a screen reader gives: the red asterisk after a required label is drawn only, not read.
const nameField = () => screen.getByRole("textbox", { name: en.editor.name }) as HTMLInputElement;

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

  it("shares the package's link in website chats until that's turned off, and saves the choice", async () => {
    const { sent } = await setup(saved({}));
    const chatLink = screen.getByRole("checkbox", { name: en.editor.chatLink });
    expect(chatLink.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(en.editor.chatLinkHint)).toBeTruthy();
    await userEvent.click(chatLink);
    expect(chatLink.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0]!.body).toMatchObject({ revision: 3, chatLink: false });
    cleanup();
    await setup(saved({ chatLink: false }));
    expect(screen.getByRole("checkbox", { name: en.editor.chatLink }).getAttribute("aria-checked")).toBe("false");
  });

  it("names texts on the link switch only where the receptionist can answer texts, and saves the same choice", async () => {
    const { sent } = await setup(saved({}), { textReplies: true });
    const chatLink = screen.getByRole("checkbox", { name: en.editor.chatLinkWithTexts });
    expect(screen.getByText(en.editor.chatLinkHintWithTexts)).toBeTruthy();
    expect(screen.queryByText(en.editor.chatLinkHint)).toBeNull();
    await userEvent.click(chatLink);
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(sent("PATCH")).toHaveLength(1));
    expect(sent("PATCH")[0]!.body).toMatchObject({ revision: 3, chatLink: false });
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

describe("what keeps a package from being sent", () => {
  const described = (element: Element) => document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

  const lacking = () => saved({ status: "draft", emailSubject: "", items: [], audience: "selected", receptionistIds: [] });

  it("opens with nothing in red, though the package lacks what it needs to be sent", async () => {
    await setup(lacking(), { settings: { replyTo: "" } });
    expect(screen.queryByTestId("package-issues")).toBeNull();
    // No message under a field either: each is a FieldError, an alert.
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(document.querySelectorAll("[aria-invalid=true], [data-invalid=true]")).toHaveLength(0);
    expect(screen.getByText(en.editor.noItems).className).not.toContain("text-destructive");
  });

  it("lists in red at the top, once Switch on is clicked, what keeps it from being sent, in the order of the page, each item taking the cursor to its field, which is marked too", async () => {
    const { sent } = await setup(lacking(), { settings: { replyTo: "" } });
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.activate })[0]!);
    expect(toast.error).toHaveBeenCalledWith(en.errors.fixToSend);
    expect(sent("POST")).toHaveLength(0);
    const alert = screen.getByTestId("package-issues");
    expect(alert.getAttribute("role")).toBe("alert");
    // Brought into view, with the cursor on it.
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(within(alert).getByText(en.editor.issuesTitle)).toBeTruthy();
    expect(within(alert).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      en.issues.no_items,
      en.issues.no_subject,
      en.issues.no_receptionists,
      `Fill in these sending settings: Reply-to email. ${en.editor.openSettings}`,
    ]);
    // The settings are on the Autoresponders page: the link goes to their card there.
    expect(within(alert).getByRole("link", { name: en.editor.openSettings }).getAttribute("href")).toBe("/agent/packages#sending-settings");

    const subject = screen.getByRole("textbox", { name: en.editor.subject });
    expect(subject.getAttribute("aria-invalid")).toBe("true");
    expect(described(subject)).toBe(en.issues.no_subject);
    const upload = screen.getByRole("button", { name: en.editor.upload });
    expect(described(upload)).toBe(en.issues.no_items);
    expect(screen.getByText(en.editor.noItems).className).toContain("text-destructive");
    const receptionists = document.querySelector("[aria-haspopup=listbox]")!;
    expect(receptionists.getAttribute("aria-invalid")).toBe("true");
    expect(described(receptionists)).toBe(en.issues.no_receptionists);

    await userEvent.click(within(alert).getByRole("button", { name: en.issues.no_subject }));
    expect(document.activeElement).toBe(subject);
    await userEvent.click(within(alert).getByRole("button", { name: en.issues.no_items }));
    expect(document.activeElement).toBe(upload);
  });

  it("puts a red asterisk after what the package can't be saved or sent without, which a screen reader hears as required", async () => {
    await setup(saved({ status: "draft", audience: "selected", receptionistIds: [] }));
    expect(screen.getByTestId("required-note").textContent).toBe(en.fields.requiredNote);
    for (const field of [nameField(), screen.getByRole("textbox", { name: en.editor.subject }), screen.getByRole("spinbutton", { name: en.editor.linkDays })] as HTMLInputElement[]) {
      expect(field.getAttribute("aria-required")).toBe("true");
      expect(field.labels?.[0]?.textContent).toMatch(/^[^*]+\*$/);
    }
    for (const label of [en.editor.offerWhen, en.editor.body]) expect(screen.getByRole("textbox", { name: label }).getAttribute("aria-required")).toBeNull();
    expect(screen.getByText(en.editor.files).textContent).toBe(`${en.editor.files}*`);
    // The box of chosen receptionists shows its name now, asterisk and all.
    expect(screen.getByText(en.editor.receptionists).textContent).toBe(`${en.editor.receptionists}*`);
    expect(document.querySelector("[aria-haspopup=listbox]")!.getAttribute("aria-required")).toBe("true");
  });

  it("takes a field's mark away as soon as it is filled in, and the list with it", async () => {
    await setup(saved({ status: "draft", emailSubject: "" }));
    const subject = screen.getByRole("textbox", { name: en.editor.subject });
    expect(subject.getAttribute("aria-invalid")).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.activate })[0]!);
    expect(subject.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("package-issues")));
    await userEvent.type(subject, "Your move-in package");
    expect(subject.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByTestId("package-issues")).toBeNull();
  });

  it("says the sending settings must be saved while they never were, whatever their fields suggest, once a test is asked for", async () => {
    const { sent } = await setup(saved({}), { settings: { saved: false, senderName: "", replyTo: "", mailingAddress: "" } });
    expect(screen.queryByTestId("package-issues")).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.sendTest })[0]!);
    expect(within(screen.getByTestId("package-issues")).getByText(en.issues.settings_unsaved)).toBeTruthy();
    expect(sent("POST")).toHaveLength(0);
  });

  it("sends no test while the settings lack something, and says to fix what the list names", async () => {
    const { sent } = await setup(saved({}), { settings: { mailingAddress: "" } });
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.sendTest })[0]!);
    expect(toast.error).toHaveBeenCalledWith(en.errors.fixToSend);
    expect(sent("POST")).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("package-issues")));
  });

  it("asks again when the server knows of something missing that the page doesn't, and shows it", async () => {
    const { sent } = await setup(saved({}), { refusal: { method: "POST", status: 409, code: "info_package_not_ready" }, settingsLater: { replyTo: "" } });
    expect(screen.queryByTestId("package-issues")).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.sendTest })[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.errors.fixToSend));
    // Not the old words, which asked to switch on a package a test doesn't need switched on.
    expect(toast.error).not.toHaveBeenCalledWith(en.errors.notReady);
    expect(sent("POST")).toHaveLength(1);
    expect(await screen.findByText("Fill in these sending settings: Reply-to email.", { exact: false })).toBeTruthy();
  });

  it("checks a save first: what the server would refuse is marked once Save is clicked, the first field gets the cursor, and nothing is sent", async () => {
    const { sent } = await setup(saved({}));
    await userEvent.clear(nameField());
    const itemName = screen.getByRole("textbox", { name: "Name of item 1" });
    await userEvent.clear(itemName);
    const days = screen.getByRole("spinbutton", { name: en.editor.linkDays });
    await userEvent.clear(days);
    await userEvent.type(days, "120");
    // Nothing is red while it's typed, before a click of Save.
    for (const field of [nameField(), itemName, days]) expect(field.getAttribute("aria-invalid")).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    expect(toast.error).toHaveBeenCalledWith(en.errors.fixToSave);
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
    expect(described(nameField())).toBe(en.fields.nameMissing);
    expect(described(itemName)).toBe(en.fields.itemName);
    expect(described(days)).toBe("Enter a whole number of days from 1 to 90.");
    // The first one on the page.
    await waitFor(() => expect(document.activeElement).toBe(nameField()));
    expect(sent("PATCH")).toHaveLength(0);
    // From then on the marks follow what is typed.
    await userEvent.type(nameField(), "Move-in package");
    expect(nameField().getAttribute("aria-invalid")).toBeNull();
    expect(days.getAttribute("aria-invalid")).toBe("true");
  });

  it("marks, once Save is clicked, a language's text without a subject, and a variable the email doesn't know", async () => {
    await setup(saved({}));
    await userEvent.click(screen.getByRole("button", { name: en.editor.addLanguage }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Spanish" }));
    const spanish = screen.getByRole("group", { name: "Spanish" });
    await userEvent.type(within(spanish).getByLabelText("Text in Spanish"), "Hola, aquí está.");
    const spanishSubject = within(spanish).getByLabelText("Subject in Spanish");
    const subject = screen.getByRole("textbox", { name: en.editor.subject });
    await userEvent.type(subject, " {{{{name}}");
    expect(spanishSubject.getAttribute("aria-invalid")).toBeNull();
    expect(subject.getAttribute("aria-invalid")).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    expect(spanishSubject.getAttribute("aria-invalid")).toBe("true");
    expect(described(spanishSubject)).toBe(en.errors.translations);
    expect(described(subject)).toBe("Use only {{first_name}}, {{business_name}} and {{package_name}} in the subject and text.");
    await waitFor(() => expect(document.activeElement).toBe(subject));
  });

  // A draft is saved without what it needs to be sent, so it can be finished later.
  it("saves a draft that still lacks what it needs to be sent, says so, and keeps in red what's left", async () => {
    const { sent } = await setup(saved({ status: "draft", emailSubject: "", issues: ["no_subject"] }));
    await userEvent.type(nameField(), " 2027");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(en.toast.savedNotReady.replace("{{name}}", "Move-in package 2027")));
    expect(sent("PATCH")).toHaveLength(1);
    expect(within(screen.getByTestId("package-issues")).getAllByRole("listitem").map((item) => item.textContent)).toEqual([en.issues.no_subject]);
    expect(screen.getByRole("textbox", { name: en.editor.subject }).getAttribute("aria-invalid")).toBe("true");
  });

  it("waits for the next click to mark anything again once a save leaves nothing to fix", async () => {
    const { sent } = await setup(saved({ status: "draft" }));
    await userEvent.clear(nameField());
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
    await userEvent.type(nameField(), "Welcome kit");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(en.toast.saved.replace("{{name}}", "Welcome kit")));
    expect(sent("PATCH")).toHaveLength(1);
    await waitFor(() => expect(nameField().disabled).toBe(false));
    await userEvent.clear(nameField());
    expect(nameField().getAttribute("aria-invalid")).toBeNull();
  });

  it("marks the field a refused save names, with the server's words, until it changes", async () => {
    await setup(saved({}), { refusal: { method: "PATCH", status: 409, code: "info_package_name_taken" } });
    await userEvent.type(nameField(), " 2");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(nameField().getAttribute("aria-invalid")).toBe("true"));
    expect(described(nameField())).toBe(en.errors.nameTaken);
    expect(toast.error).toHaveBeenCalledWith(en.errors.nameTaken);
    await waitFor(() => expect(document.activeElement).toBe(nameField()));
    await userEvent.type(nameField(), "b");
    expect(nameField().getAttribute("aria-invalid")).toBeNull();
  });

  it("says why a package that is on can't be saved without what it needs", async () => {
    await setup(saved({}), { refusal: { method: "PATCH", status: 409, code: "info_package_incomplete" } });
    await userEvent.type(nameField(), " 2");
    await userEvent.click(screen.getAllByRole("button", { name: en.actions.save })[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(en.errors.fixToSaveOn));
  });
});
