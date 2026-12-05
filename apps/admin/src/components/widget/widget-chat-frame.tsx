"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { WidgetChatClient } from "./widget-chat-client";

type WidgetChatFrameProps = Parameters<typeof WidgetChatClient>[0];

/**
 * The chat with the query client it loads its settings through. It lives with
 * the chat, so the Talk button's frame never downloads it.
 */
export function WidgetChatFrame(props: WidgetChatFrameProps) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: false } } }));

  return (
    <QueryClientProvider client={queryClient}>
      <WidgetChatClient {...props} />
    </QueryClientProvider>
  );
}
