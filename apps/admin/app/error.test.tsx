// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import ErrorPage from "./error";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@/lib/browser-error-reporting", () => ({ captureBrowserError: capture }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("tells the website widget's loader that the chat failed, so a phone's full-screen chat gets its bubble back", () => {
  const loader = { postMessage: vi.fn() };
  vi.spyOn(window, "parent", "get").mockReturnValue(loader as unknown as Window);
  render(<ErrorPage error={new Error("render failed")} retry={vi.fn()} />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(loader.postMessage).toHaveBeenCalledWith({ type: "widget-error" }, "*");
});

it("sends nothing from a page that isn't in a frame", () => {
  const post = vi.spyOn(window, "postMessage");
  render(<ErrorPage error={new Error("render failed")} retry={vi.fn()} />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  expect(capture).toHaveBeenCalled();
});
