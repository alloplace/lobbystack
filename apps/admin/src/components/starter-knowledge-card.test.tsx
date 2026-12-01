// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StarterKnowledgeCard, starterKnowledgeQueryKey, type StarterKnowledgeState } from "./starter-knowledge-card";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: "en" }, t: (key: string, options?: Record<string, unknown>) => options ? `${key} ${JSON.stringify(options)}` : key }),
}));

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

type Load = NonNullable<StarterKnowledgeState["load"]>;
const load = (overrides: Partial<Load> = {}): Load => ({
  id: "load-1",
  industry: "strata_management",
  status: "loaded",
  error: null,
  outcome: {},
  reviewedAt: null,
  items: [
    { key: "file:guides/01-what-the-strata-team-helps-with.md", kind: "document", title: "What the strata team helps with", changed: false },
    { key: "faq:contact", kind: "snippet", title: "How can I reach you?", changed: true },
    { key: "rule:safety", kind: "rule", title: "Emergencies first", changed: false },
    { key: "service:manager-meeting", kind: "service", title: "Meeting with the strata manager", changed: false },
  ],
  ...overrides,
});

/** answers: what each request gets, by method; GET answers with the state. refused: the error a POST gets instead. */
function setup(state: StarterKnowledgeState | null, options: { canManage?: boolean; answers?: Partial<Record<"POST" | "DELETE" | "REVIEW", unknown>>; refused?: string; offered?: readonly string[] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  // The server's state, which a write's answer replaces, as the server's own reads would show it.
  let current = state;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "GET") return current ? Response.json(current) : Response.json({ error: "Not found.", code: "not_found" }, { status: 404 });
    if (method === "POST" && options.refused) return Response.json({ error: options.refused, code: "invalid_request" }, { status: 400 });
    const answer = String(url).startsWith("/api/knowledge/starter/review") ? options.answers?.REVIEW : options.answers?.[method as "POST" | "DELETE"];
    if (method === "DELETE") current = { industry: current?.industry ?? null, load: null };
    else if (answer) current = answer as StarterKnowledgeState;
    return Response.json(answer ?? current);
  });
  vi.stubGlobal("fetch", fetchMock);
  const onChanged = vi.fn(async () => {});
  const view = render(<QueryClientProvider client={client}><StarterKnowledgeCard businessId="business" canManage={options.canManage ?? true} offered={options.offered} onChanged={onChanged} /></QueryClientProvider>);
  const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== "GET").map(([url, init]) => ({ url: String(url), method: init!.method, body: init!.body ? JSON.parse(String(init!.body)) : undefined }));
  return { client, fetchMock, onChanged, view, writes };
}

describe("the Knowledge page's starter knowledge card", () => {
  it("offers an owner an industry's starter knowledge when the business has none", async () => {
    const { onChanged, writes } = setup({ industry: null, load: null }, { answers: { POST: { industry: "strata_management", load: load({ status: "queued", items: [] }) } } });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.choose" }));
    const dialog = await screen.findByRole("dialog");
    const add = within(dialog).getByRole("button", { name: "sections.knowledge.starter.add" });
    expect(add).toHaveProperty("disabled", true);
    await userEvent.click(within(dialog).getByRole("button", { name: "Strata property management" }));
    await userEvent.click(add);
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "POST", body: { industry: "strata_management" } }]));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("starts the picker on the industry picked at onboarding when its answers were left out", async () => {
    setup({ industry: "other", load: null });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.choose" }));
    expect(within(await screen.findByRole("dialog")).getByRole("button", { name: "Other local business" }).getAttribute("aria-pressed")).toBe("true");
  });

  /** The names on the picker's cards, in order. */
  const pickerCards = (dialog: HTMLElement) => within(dialog).getAllByRole("button").filter((button) => button.hasAttribute("aria-pressed")).map((button) => document.getElementById(button.getAttribute("aria-labelledby") ?? "")?.textContent);

  it("offers only the industries the deployment does", async () => {
    const { writes } = setup({ industry: null, load: null }, { offered: ["real_estate_agent", "real_estate_brokerage"], answers: { POST: { industry: "real_estate_agent", load: load({ industry: "real_estate_agent", status: "queued", items: [] }) } } });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.choose" }));
    const dialog = await screen.findByRole("dialog");
    expect(pickerCards(dialog)).toEqual(["Real estate agent", "Real estate brokerage"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Real estate agent" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "sections.knowledge.starter.add" }));
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "POST", body: { industry: "real_estate_agent" } }]));
  });

  it("keeps the business's own industry in the picker once the deployment no longer offers it", async () => {
    setup({ industry: "strata_management", load: null }, { offered: ["real_estate_agent", "real_estate_brokerage"] });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.choose" }));
    const dialog = await screen.findByRole("dialog");
    expect(pickerCards(dialog)).toEqual(["Strata property management", "Real estate agent", "Real estate brokerage"]);
    // It is the one picked, so its starter knowledge can be added back.
    expect(within(dialog).getByRole("button", { name: "Strata property management" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).getByRole("button", { name: "sections.knowledge.starter.add" })).toHaveProperty("disabled", false);
  });

  it("shows nothing to a viewer of a business without starter knowledge, or where it is switched off", async () => {
    const viewer = setup({ industry: null, load: null }, { canManage: false });
    await waitFor(() => expect(viewer.fetchMock).toHaveBeenCalled());
    expect(viewer.view.container.textContent).toBe("");
    cleanup();
    const off = setup(null);
    await waitFor(() => expect(off.fetchMock).toHaveBeenCalled());
    expect(off.view.container.textContent).toBe("");
  });

  it("shows a load in progress, and refreshes the list once it is done", async () => {
    const { client, onChanged } = setup({ industry: "strata_management", load: load({ status: "loading", items: [] }) });
    expect(await screen.findByText("sections.knowledge.starter.adding")).toBeTruthy();
    expect(screen.getByText("sections.knowledge.starter.status.loading")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "sections.knowledge.starter.markReviewed" })).toBeNull();
    client.setQueryData(starterKnowledgeQueryKey("business"), { industry: "strata_management", load: load() });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(`sections.knowledge.starter.ready ${JSON.stringify({ count: 4 })}`)).toBeTruthy();
  });

  it("lists what a ready load added, marks what the owner changed, and records the review", async () => {
    const reviewed = { industry: "strata_management", load: load({ reviewedAt: "2026-12-01T12:00:00.000Z" }) };
    const { writes } = setup({ industry: "strata_management", load: load() }, { answers: { REVIEW: reviewed } });
    expect(await screen.findByText(`sections.knowledge.starter.title ${JSON.stringify({ industry: "Strata property management" })}`)).toBeTruthy();
    expect(screen.getByText("sections.knowledge.starter.reviewPrompt")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "sections.knowledge.starter.showItems" }));
    expect(screen.getByText("sections.knowledge.starter.kinds.document")).toBeTruthy();
    expect(screen.getByText("Meeting with the strata manager")).toBeTruthy();
    const changed = screen.getByText("How can I reach you?").closest("li")!;
    expect(within(changed).getByText("sections.knowledge.starter.changed")).toBeTruthy();
    expect(within(screen.getByText("Emergencies first").closest("li")!).queryByText("sections.knowledge.starter.changed")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "sections.knowledge.starter.markReviewed" }));
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter/review?businessId=business", method: "POST", body: undefined }]));
    expect(await screen.findByText(/^sections\.knowledge\.starter\.reviewedOn/)).toBeTruthy();
    expect(screen.queryByText("sections.knowledge.starter.reviewPrompt")).toBeNull();
  });

  it("explains a load stopped by the plan's knowledge storage, and tries it again", async () => {
    const { writes } = setup({ industry: "strata_management", load: load({ status: "partial", error: "3 of the starter items couldn't be added.", outcome: { failed: [{ key: "file:guides/01.md", reason: "knowledge_storage_full" }] } }) });
    expect(await screen.findByText("sections.knowledge.starter.storageFull")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "sections.knowledge.starter.retry" }));
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "POST", body: { industry: "strata_management" } }]));
  });

  it("says some items couldn't be added for another reason, and offers to try again", async () => {
    setup({ industry: "strata_management", load: load({ status: "partial", error: "1 of the starter items couldn't be added.", outcome: { failed: [{ key: "service:move-booking", reason: "unknown" }] } }) });
    expect(await screen.findByText("sections.knowledge.starter.partial")).toBeTruthy();
    expect(screen.getByRole("button", { name: "sections.knowledge.starter.retry" })).toBeTruthy();
  });

  it("says a load stopped before the end in the dashboard's language, not the API's English error", async () => {
    setup({ industry: "strata_management", load: load({ status: "failed", error: "The worker gave up after repeated errors.", items: [] }) });
    expect(await screen.findByText("sections.knowledge.starter.failed")).toBeTruthy();
    expect(screen.queryByText("The worker gave up after repeated errors.")).toBeNull();
    expect(screen.getByText("sections.knowledge.starter.status.failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "sections.knowledge.starter.retry" })).toBeTruthy();
  });

  it("says so when trying again is refused, instead of doing nothing", async () => {
    const { writes } = setup({ industry: "strata_management", load: load({ status: "failed", error: "The worker gave up after repeated errors.", items: [] }) }, { refused: "There's no starter knowledge for that industry." });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.retry" }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("There's no starter knowledge for that industry."));
    // The card stays as it was, with Try again still there.
    expect(screen.getByRole("button", { name: "sections.knowledge.starter.retry" })).toHaveProperty("disabled", false);
  });

  it("reads a load nothing has happened to for ten minutes as stopped, and tries it again", async () => {
    const { writes } = setup({ industry: "strata_management", load: load({ status: "loading", stalled: true, items: [] }) }, { answers: { POST: { industry: "strata_management", load: load({ status: "queued", stalled: false, items: [] }) } } });
    expect(await screen.findByText("sections.knowledge.starter.failed")).toBeTruthy();
    expect(screen.getByText("sections.knowledge.starter.status.failed")).toBeTruthy();
    expect(screen.queryByText("sections.knowledge.starter.adding")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "sections.knowledge.starter.retry" }));
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "POST", body: { industry: "strata_management" } }]));
    expect(await screen.findByText("sections.knowledge.starter.adding")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "sections.knowledge.starter.retry" })).toBeNull();
  });

  it("changes the industry to another one", async () => {
    const { writes } = setup({ industry: "strata_management", load: load() });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.changeIndustry" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("sections.knowledge.starter.changeDescription")).toBeTruthy();
    const change = within(dialog).getByRole("button", { name: "sections.knowledge.starter.change" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Strata property management" }));
    // The industry it already has changes nothing.
    expect(change).toHaveProperty("disabled", true);
    await userEvent.click(within(dialog).getByRole("button", { name: "Other local business" }));
    await userEvent.click(change);
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "POST", body: { industry: "other" } }]));
  });

  it("removes it once confirmed, and says what stays the owner's", async () => {
    const { onChanged, writes } = setup({ industry: "strata_management", load: load() }, { answers: { DELETE: { deleted: 3, ownerKept: ["How can I reach you?"] } } });
    await userEvent.click(await screen.findByRole("button", { name: "sections.knowledge.starter.remove" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText("sections.knowledge.starter.removeDescription")).toBeTruthy();
    await userEvent.click(within(confirm).getByRole("button", { name: "sections.knowledge.starter.remove" }));
    await waitFor(() => expect(writes()).toEqual([{ url: "/api/knowledge/starter?businessId=business", method: "DELETE", body: undefined }]));
    expect(toast.success).toHaveBeenCalledWith(`sections.knowledge.starter.removedKept ${JSON.stringify({ count: 1 })}`);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("gives a viewer the state without the owner's actions", async () => {
    setup({ industry: "strata_management", load: load() }, { canManage: false });
    expect(await screen.findByRole("button", { name: "sections.knowledge.starter.showItems" })).toBeTruthy();
    for (const action of ["markReviewed", "changeIndustry", "remove", "retry"]) expect(screen.queryByRole("button", { name: `sections.knowledge.starter.${action}` })).toBeNull();
  });
});
