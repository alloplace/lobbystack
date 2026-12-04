import { NextResponse } from "next/server";

import { getSurveyTemplateInTransaction, installSurveyTemplateInTransaction, isSurveyTemplatesEnabled, readSurveyTemplateInstallInput } from "@lobbystack/domain";
import { logEvent } from "@lobbystack/telemetry/node";
import { asApiResponse, jsonError, withOperatorTransaction } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

// One template of the Surveys page's library (docs/features/surveys.md). GET
// gives it with its survey in one language, for the preview: ?locale=fr
// chooses it, else the language the business's calls open in. Anyone on the
// team reads it. POST installs it for an owner or admin: a copy of its survey
// becomes a new draft survey of the business, answered with 201 and the
// survey as POST /api/surveys answers. The body may name the language to
// copy, as { "locale": "fr" }. Both answer 404 while SURVEY_TEMPLATES_ENABLED
// is off.

type Context = { params: Promise<{ templateKey: string }> };

const switchedOff = () => jsonError("Not found.", 404, "not_found");

export async function GET(request: Request, { params }: Context) {
  try {
    if (!isSurveyTemplatesEnabled()) return switchedOff();
    const { templateKey } = await params;
    const locale = new URL(request.url).searchParams.get("locale")?.trim().toLowerCase() || undefined;
    return NextResponse.json(await withOperatorTransaction(request, async ({ businessId, tx }) => ({
      template: await getSurveyTemplateInTransaction(tx, { businessId, templateKey, locale }),
    })));
  } catch (error) { return asApiResponse(error); }
}

/** The body, which may be empty. */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw jsonError("Invalid JSON body.", 400, "invalid_json");
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    if (!isSurveyTemplatesEnabled()) return switchedOff();
    const { templateKey } = await params;
    const { locale } = readSurveyTemplateInstallInput(await readBody(request));
    const { survey, template, userId, businessId } = await withOperatorTransaction(request, async ({ session, businessId, tx }) => ({
      ...await installSurveyTemplateInTransaction(tx, { businessId, actorUserId: session.user.id, templateKey, locale }),
      userId: session.user.id,
      businessId,
    }), { minimumRole: "business_admin" });
    // After the commit, so the line counts only installs that happened. Never a survey's words.
    logEvent("info", "survey.template_installed", { businessId, userId, surveyId: survey.id, template: template.key, version: template.version, locale: template.locale });
    return NextResponse.json({ survey }, { status: 201 });
  } catch (error) { return asApiResponse(error); }
}
