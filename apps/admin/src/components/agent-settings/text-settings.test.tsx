// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/product-analytics", () => ({ useTelemetry: () => ({ track: vi.fn() }) }));

import { AnswerTextsItem, ReceptionistTextsItem } from "./text-settings";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

// Answer texts and a receptionist's own switch on AI settings
// (docs/roadmap/sms-ai-replies.md): when the setting can't be read, neither
// switch pretends to be off; each says so and offers Retry.

describe("the text switches on AI settings", () => {
  it("says Answer texts couldn't load, with Retry, instead of showing it off", () => {
    const retry = vi.fn();
    render(<AnswerTextsItem canManage failed loading={false} retry={retry} save={vi.fn()} saved={undefined} />);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("agent:actions.loadFailed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "agent:actions.retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("says a receptionist's texts couldn't load, with Retry, instead of showing them off", () => {
    const retry = vi.fn();
    render(<ReceptionistTextsItem answers={undefined} businessOn={false} canManage failed loading={false} retry={retry} save={vi.fn()} />);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("agent:actions.loadFailed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "agent:actions.retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("shows the switch once the setting loads", () => {
    render(<AnswerTextsItem canManage failed={false} loading={false} retry={vi.fn()} save={vi.fn()} saved={{ mode: "always", canEdit: true, canadianNumber: true, receptionists: [] }} />);
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("agent:actions.loadFailed")).toBeNull();
  });
});
