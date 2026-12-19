// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CALL_LINKS_ENDPOINT, useCallWindowLinks } from "./widget-call-links";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answer = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
const download = `${window.location.origin}/d/${"a".repeat(40)}`;

// docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat
describe("the links a call from the website chat shows in its window", () => {
  it("reads the call's package links and web links once it connects, and after each answer", async () => {
    const fetch = vi.fn(async () => answer({ links: [{ packageName: "Brochure", url: download }], addresses: [{ label: "Sign-up page", url: "https://example.com/signup" }] }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { live: boolean; backendAnswers: number }) => useCallWindowLinks({ linksToken: "token_1", ...props }), { initialProps: { live: false, backendAnswers: 0 } });
    expect(fetch).not.toHaveBeenCalled();
    rerender({ live: true, backendAnswers: 0 });
    await waitFor(() => expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]));
    expect(result.current.links).toEqual([{ packageName: "Brochure", url: download }]);
    expect(fetch).toHaveBeenCalledWith(CALL_LINKS_ENDPOINT, expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "token_1" }) }));

    // An answer without the web links, as when the server couldn't read them, keeps those shown.
    fetch.mockResolvedValueOnce(answer({ links: [] }));
    rerender({ live: true, backendAnswers: 1 });
    await waitFor(() => expect(result.current.links).toEqual([]));
    expect(result.current.webLinks).toEqual([{ label: "Sign-up page", url: "https://example.com/signup" }]);
  });

  it("shows none for a call without a links token, and none of the last call's for a new one", async () => {
    const fetch = vi.fn(async () => answer({ links: [], addresses: [{ label: "Docs", url: "https://example.com/docs" }] }));
    vi.stubGlobal("fetch", fetch);
    const { result, rerender } = renderHook((props: { linksToken: string | null }) => useCallWindowLinks({ ...props, live: true, backendAnswers: 0 }), { initialProps: { linksToken: null as string | null } });
    expect(result.current).toEqual({ links: [], webLinks: [] });
    expect(fetch).not.toHaveBeenCalled();
    rerender({ linksToken: "token_1" });
    await waitFor(() => expect(result.current.webLinks).toHaveLength(1));
    fetch.mockImplementation(async () => answer({ links: [], addresses: [] }));
    rerender({ linksToken: "token_2" });
    await waitFor(() => expect(result.current.webLinks).toEqual([]));
  });
});
