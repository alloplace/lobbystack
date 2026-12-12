import { schedulerWebhookRoute } from "@/lib/scheduler-webhook-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = schedulerWebhookRoute("calendly");
