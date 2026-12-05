"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Asks the loader to close the panel the chat shows in. */
function closePanel(): void {
  window.parent?.postMessage({ type: "close" }, "*");
}

/**
 * The chat's own close button. It shows once the loader says the chat is in a
 * panel over the website (`{ type: "panel", closable: true }`), never for a
 * chat in the page's own element, which stays where it is. On a phone the open
 * chat covers the whole screen and the loader hides its bubble, so this button,
 * or Escape on a keyboard, takes the visitor back to the website.
 */
export function WidgetChatClose() {
  const { t } = useTranslation("widget");
  const [closable, setClosable] = useState(false);

  // Registered before the chat tells the loader it's ready, which the loader answers with the panel's word.
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as { type?: string; closable?: unknown } | null;
      if (data && data.type === "panel") setClosable(data.closable === true);
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  useEffect(() => {
    if (!closable) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closePanel();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [closable]);

  if (!closable) return null;
  // 44 pixels to tap, as phones ask, without making the header's row taller.
  return (
    <Button type="button" variant="ghost" size="icon-lg" className="-my-1 -mr-2 ml-auto size-11 shrink-0 rounded-full text-zinc-500" aria-label={t("chat.close")} onClick={closePanel}>
      <X aria-hidden="true" className="size-5" />
    </Button>
  );
}
