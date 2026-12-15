import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ follow: vi.fn(), report: vi.fn(), download: vi.fn() }));
vi.mock("@lobbystack/domain", () => ({ followInfoPackageDownload: mocks.follow }));
vi.mock("@/lib/domain-context", () => ({ createWorkerDomainContext: () => ({ db: "worker" }) }));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));
vi.mock("@/lib/storage", () => ({ getStorageProvider: () => ({ createDownloadUrl: mocks.download }) }));

import { GET, HEAD } from "./route";

const TOKEN = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyAhIiMkJSYnKCkqKywtLi8w";
const ITEM = "0b6c3c4e-2f43-4a51-9d0e-6a3b8e0f7d21";

function click(itemId = ITEM) {
  return [new Request(`https://app.example.com/d/${TOKEN}/${itemId}`), { params: Promise.resolve({ token: TOKEN, itemId }) }] as const;
}

beforeEach(() => {
  mocks.follow.mockResolvedValue({ kind: "file", objectKey: "b1/package/o1/bylaws.pdf" });
  mocks.download.mockResolvedValue("https://files.example.com/b1/package/o1/bylaws.pdf?signature=abc");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("a document on a package email's download page", () => {
  it("counts the download and sends the browser to the file by an address that works five minutes, passing no referrer", async () => {
    const response = await GET(...click());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://files.example.com/b1/package/o1/bylaws.pdf?signature=abc");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    // Found without a count, then counted once the file's address is made.
    expect(mocks.follow.mock.calls).toEqual([[{ db: "worker" }, { token: TOKEN, itemId: ITEM, count: false }], [{ db: "worker" }, { token: TOKEN, itemId: ITEM, count: true }]]);
    expect(mocks.download).toHaveBeenCalledExactlyOnceWith({ key: "b1/package/o1/bylaws.pdf", expiresInSeconds: 300 });
  });

  it("counts nothing, and asks the visitor to try again, when the file's address can't be made", async () => {
    const failure = new Error("storage unavailable");
    mocks.download.mockRejectedValue(failure);
    const response = await GET(...click());
    expect(response.status).toBe(503);
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { token: TOKEN, itemId: ITEM, count: false });
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "info_package.download", route: "/d/[token]/[itemId]" });
  });

  it("still sends the person to the document when only the count fails", async () => {
    const failure = new Error("connection reset");
    mocks.follow.mockResolvedValueOnce({ kind: "file", objectKey: "b1/package/o1/bylaws.pdf" }).mockRejectedValueOnce(failure);
    const response = await GET(...click());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain("bylaws.pdf?signature=abc");
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "info_package.download_count", route: "/d/[token]/[itemId]" });
  });

  it("opens a link at its own address", async () => {
    mocks.follow.mockResolvedValue({ kind: "link", url: "https://maple.example/elevator" });
    const response = await GET(...click());
    expect(response.headers.get("location")).toBe("https://maple.example/elevator");
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("counts nothing for a link checker that only looks", async () => {
    await HEAD(...click());
    expect(mocks.follow).toHaveBeenCalledExactlyOnceWith({ db: "worker" }, { token: TOKEN, itemId: ITEM, count: false });
  });

  it("goes back to the page, which says why, when the link no longer opens the document", async () => {
    mocks.follow.mockResolvedValue(null);
    const response = await GET(...click("not-an-item"));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/d/${TOKEN}`);
  });

  it("asks the visitor to try again, and reports why, when the document can't be found", async () => {
    const failure = new Error("connection refused");
    mocks.follow.mockRejectedValue(failure);
    const response = await GET(...click());
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, { operation: "info_package.download", route: "/d/[token]/[itemId]" });
  });
});
