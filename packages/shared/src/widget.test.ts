import { describe, expect, it } from "vitest";

import { widgetChatRequestSchema, widgetLeadRequestSchema } from "./index";
import { WIDGET_CHAT_MESSAGE_MAX_LENGTH, WIDGET_LEAD_MAX_LENGTHS } from "./widget";

const visitorId = "5ef3b4ef-720d-47a7-8320-e6f4707a64e2";
const messageId = "0b8f0b9e-3c43-4f33-9a8e-3f9d4c1f2a10";

describe("a website chat message", () => {
  it("holds up to a thousand characters", () => {
    expect(WIDGET_CHAT_MESSAGE_MAX_LENGTH).toBe(1_000);
    expect(widgetChatRequestSchema.safeParse({ visitorId, messageId, content: "a".repeat(1_000) }).success).toBe(true);
  });

  it("is refused past that, as too big, on its content", () => {
    const parsed = widgetChatRequestSchema.safeParse({ visitorId, messageId, content: "a".repeat(1_001) });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues).toEqual([expect.objectContaining({ code: "too_big", path: ["content"] })]);
  });
});

describe("the chat's contact form", () => {
  it.each(Object.entries(WIDGET_LEAD_MAX_LENGTHS))("takes a %s of up to %i characters", (field, max) => {
    const value = (length: number) => field === "email" ? `${"a".repeat(length - "@example.com".length)}@example.com` : "1".repeat(length);

    expect(widgetLeadRequestSchema.safeParse({ visitorId, [field]: value(max) }).success).toBe(true);
    expect(widgetLeadRequestSchema.safeParse({ visitorId, [field]: value(max + 1) }).success).toBe(false);
  });
});
