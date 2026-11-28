// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ALL_BUSINESSES_QUERY_KEY } from "@/lib/all-businesses";

import { useSwitchBusiness } from "./use-switch-business";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const pendingAnalytics = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/workspace-analytics", () => ({ recordPendingWorkspaceSwitch: pendingAnalytics.record }));

const clients: QueryClient[] = [];
afterEach(() => { cleanup(); clients.forEach((client) => client.clear()); clients.length = 0; vi.unstubAllGlobals(); vi.clearAllMocks(); });

type SwitchAnswer = () => Promise<Response>;

function setup(answer: SwitchAnswer = async () => Response.json({ ok: true })) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  clients.push(client);
  const businesses = [{ businessId: "business-1", name: "Maple Tower", active: true }, { businessId: "business-2", name: "Oak Court", active: false }];
  client.setQueryData(["businesses"], { businesses });
  client.setQueryData([ALL_BUSINESSES_QUERY_KEY, "", "all", "attention", 50, null], { items: [] });
  client.setQueryData(["contacts", "business-1"], { private: true });
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/businesses/switch") {
      const response = await answer();
      if (response.ok) { businesses[0]!.active = false; businesses[1]!.active = true; }
      return response;
    }
    return Response.json({ businesses });
  });
  vi.stubGlobal("fetch", fetchMock);
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useSwitchBusiness(), { wrapper });
  return { client, fetchMock, assign, hook };
}

describe("switching the active business", () => {
  it("stores the choice on the server and reloads the page on screen for the business", async () => {
    const { client, fetchMock, hook } = setup();
    await act(async () => { await hook.result.current.switchBusiness("business-2"); });

    expect(fetchMock).toHaveBeenCalledWith("/api/businesses/switch", expect.objectContaining({ method: "POST", credentials: "include", body: JSON.stringify({ businessId: "business-2" }) }));
    expect(pendingAnalytics.record).toHaveBeenCalledWith("business-2", "business-1");
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(router.push).not.toHaveBeenCalled();
    // The list of businesses is read again, so the sidebar names the new one.
    await waitFor(() => expect(client.getQueryData<{ businesses: Array<{ businessId: string; active: boolean }> }>(["businesses"])?.businesses.find((business) => business.active)?.businessId).toBe("business-2"));
    expect(hook.result.current.switchingTo).toBeNull();
  });

  it("drops what the browser held of the business before, and keeps what belongs to the account", async () => {
    const { client, hook } = setup();
    await act(async () => { await hook.result.current.switchBusiness("business-2"); });

    expect(client.getQueryData(["contacts", "business-1"])).toBeUndefined();
    expect(client.getQueryData(["businesses"])).toBeDefined();
    expect(client.getQueryData([ALL_BUSINESSES_QUERY_KEY, "", "all", "attention", 50, null])).toEqual({ items: [] });
  });

  it("opens the page asked for once the business is the active one", async () => {
    const { hook } = setup();
    await act(async () => { await hook.result.current.switchBusiness("business-2", { path: "/calls" }); });

    expect(router.push).toHaveBeenCalledWith("/calls");
    expect(router.refresh).toHaveBeenCalledOnce();
    // The page on screen is on its way out, so its button keeps showing progress.
    expect(hook.result.current.switchingTo).toBe("business-2");
  });

  it("says which business is being opened while the server answers", async () => {
    let finish: (response: Response) => void = () => {};
    const { hook } = setup(() => new Promise<Response>((resolve) => { finish = resolve; }));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = hook.result.current.switchBusiness("business-2"); });
    await waitFor(() => expect(hook.result.current.switchingTo).toBe("business-2"));

    await act(async () => { finish(Response.json({ ok: true })); await pending; });
    expect(hook.result.current.switchingTo).toBeNull();
  });

  it("loads a page outside the dashboard afresh, without a move inside the app", async () => {
    const { assign, fetchMock, hook } = setup();
    await act(async () => { await hook.result.current.switchBusiness("business-2", { path: "/", reload: true }); });

    expect(fetchMock).toHaveBeenCalledWith("/api/businesses/switch", expect.anything());
    expect(assign).toHaveBeenCalledWith("/");
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(hook.result.current.switchingTo).toBe("business-2");
  });

  it("only opens the page when the business is the active one already", async () => {
    const { assign, client, fetchMock, hook } = setup();
    await act(async () => { await hook.result.current.switchBusiness("business-1", { path: "/messages" }); });
    expect(router.push).toHaveBeenCalledWith("/messages");

    await act(async () => { await hook.result.current.switchBusiness("business-1", { path: "/businesses", reload: true }); });
    expect(assign).toHaveBeenCalledWith("/businesses");

    await act(async () => { await hook.result.current.switchBusiness("business-1"); });
    expect(fetchMock).not.toHaveBeenCalledWith("/api/businesses/switch", expect.anything());
    expect(router.refresh).not.toHaveBeenCalled();
    expect(client.getQueryData(["contacts", "business-1"])).toEqual({ private: true });
    expect(hook.result.current.switchingTo).toBeNull();
  });

  it("changes nothing when the server refuses, and says so to the caller", async () => {
    const { client, hook } = setup(async () => Response.json({ error: "Forbidden" }, { status: 403 }));
    let failure: unknown;
    await act(async () => { await hook.result.current.switchBusiness("business-2", { path: "/calls" }).catch((error: unknown) => { failure = error; }); });

    expect(failure).toBeInstanceOf(Error);
    expect(client.getQueryData(["contacts", "business-1"])).toEqual({ private: true });
    expect(pendingAnalytics.record).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(hook.result.current.switchingTo).toBeNull();
  });
});
