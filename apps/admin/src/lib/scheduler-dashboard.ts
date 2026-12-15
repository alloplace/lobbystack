import type { NextResponse } from "next/server";
import { z } from "zod";

import { SchedulerError } from "@lobbystack/providers/schedulers/types";
import { asApiResponse, jsonError } from "@/lib/api-helpers";

const STATUS = { reconnect: 409, limit: 429, rejected: 400, unavailable: 503 } as const;

/**
 * A route's failure as the dashboard shows it. A scheduler's refusal keeps
 * its words, which name only the call and the status, and its kind: it is
 * the scheduler's trouble, not the dashboard's, so it isn't reported as one.
 */
export function schedulerErrorResponse(error: unknown): NextResponse {
  if (error instanceof SchedulerError) return jsonError(error.message, STATUS[error.kind], `scheduler_${error.kind}`);
  return asApiResponse(error);
}

/** PUT /api/schedulers/{connectionId}/links: each service with the event type it books in, or null to book in LobbyStack. */
export const schedulerLinksBody = z.object({
  links: z.array(z.object({ serviceId: z.uuid(), eventTypeId: z.string().trim().min(1).max(500).nullable() })).min(1).max(200),
});
