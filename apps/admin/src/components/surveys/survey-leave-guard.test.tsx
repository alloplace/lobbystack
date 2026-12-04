// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { testNavigation } from "@/lib/navigation-testing";
import { useSurveyLeaveGuard } from "./survey-leave-guard";

vi.mock("next/navigation", async () => (await import("@/lib/navigation-testing")).nextNavigationMock);
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the survey editor's question before leaving", () => {
  it("gives a link nothing to ask while nothing is unsaved", () => {
    const { result } = renderHook(() => useSurveyLeaveGuard(false));
    expect(result.current.guard("/agent/surveys")).toBeUndefined();
  });

  it("keeps a link from leaving unsaved changes, without going anywhere itself", () => {
    const { result } = renderHook(() => useSurveyLeaveGuard(true));
    const leaving = { preventDefault: vi.fn() };
    act(() => { result.current.guard("/agent/surveys")?.(leaving); });
    expect(leaving.preventDefault).toHaveBeenCalledTimes(1);
    expect(testNavigation.router.push).not.toHaveBeenCalled();
  });
});
