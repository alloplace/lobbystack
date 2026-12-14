import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

type ChatMessage = { role: string; content?: string | null; tool_calls?: unknown[] };
type ToolDefinition = { function: { name: string; parameters?: { properties?: Record<string, { enum?: string[] }> } } };
type ChatRequest = { model: string; messages: ChatMessage[]; tools?: ToolDefinition[] };
type ScriptedTurn = { kind: "text"; text: string } | { kind: "tool"; name: string; arguments: Record<string, unknown> };

// A respondent's chat with a receptionist that runs a survey
// (docs/features/surveys.md). The stand-in does what the survey's note in its
// instructions says and nothing of its own: it asks the question under "Next
// question" once the visitor agrees, saves what the visitor writes under that
// question's key, says what the tool's result gives it to say, and ends the
// survey for a visitor who says no. So a journey with it shows what the chat
// hands a model and what its tools do, never a model's judgment.
function surveyTurn(body: ChatRequest, userText: string, lastResult: Record<string, unknown> | undefined): ScriptedTurn {
  if (lastResult) {
    const next = (lastResult.next as { ask?: unknown } | undefined)?.ask;
    if (typeof lastResult.closing === "string") return { kind: "text", text: lastResult.closing };
    if (typeof next === "string") return { kind: "text", text: lastResult.ok === false ? `Sorry, that isn't an answer I can take. ${next}` : `Thanks. ${next}` };
    return { kind: "text", text: typeof lastResult.status === "string" ? "Thank you for your time." : "Your answer is changed." };
  }
  const instructions = body.messages.filter(message => message.role === "system").map(message => message.content ?? "").join("\n");
  const [, key, ask] = instructions.match(/Next question:\n- Key: ([a-z0-9_]+)\n- Ask: "(.*)"/) ?? [];
  if (/^(no|stop)\b/i.test(userText.trim())) return { kind: "tool", name: "finishSurvey", arguments: {} };
  // The opening's rule is in the note only until an answer is saved: a yes to it gets the first question.
  if (ask && instructions.includes("the visitor read the survey's opening") && /^(yes|sure|ok)\b/i.test(userText.trim())) return { kind: "text", text: ask };
  if (key) return { kind: "tool", name: "saveSurveyAnswers", arguments: { answers: [{ key, status: "answered", value: userText.trim() }] } };
  // A finished survey: an answer the visitor changes is saved under its question's key, as the note lists it.
  const changed = userText.match(/change my (\w+) answer to (.+)$/i);
  const listed = changed ? instructions.match(new RegExp(`^- (${changed[1]!.toLowerCase()}), "`, "m"))?.[1] : undefined;
  if (changed && listed) return { kind: "tool", name: "saveSurveyAnswers", arguments: { answers: [{ key: listed, status: "answered", value: changed[2]!.trim() }] } };
  return { kind: "text", text: "Thank you." };
}

// A visitor who asks for a link gets the web addresses the knowledge search
// handed over (docs/knowledge/architecture.md#give-links-in-answers), inside
// the reply's words: the first one written in a passage's text, as a plain
// address, and the page of the business's website a passage comes from (its
// url), as a Markdown link. The stand-in never makes one up.
function knowledgeLinkReply(matches: Array<{ title: string; url?: string; text: string }>): string {
  const written = matches.map(match => match.text.match(/https?:\/\/[^\s<>()]+[^\s<>().,;:!?]/)?.[0]).find(Boolean);
  const page = matches.find(match => match.url);
  const parts = [written ? `Our API documentation is at ${written}.` : "", page ? `You can also read [${page.title}](${page.url}).` : ""].filter(Boolean);
  return parts.length ? parts.join(" ") : "I don't have a link for that.";
}

// A tiny stand-in for the agent's model. It follows one script: look up
// openings for a date, book the first one when asked, or pass on a request;
// for a visitor who asks for a package, share the first package's download
// link in the chat (docs/features/info-packages.md#share-a-link-in-a-chat);
// or, for one who asks for a link, search the knowledge and give its addresses.
// Anything else gets the plain opening-hours reply the widget test expects.
// A chat that has the survey's tools follows the survey's script above.
function scriptedTurn(body: ChatRequest): ScriptedTurn {
  const french = body.messages.some(message => (message.content ?? "").includes("Reply in French"));
  const tools = new Set((body.tools ?? []).map(tool => tool.function.name));
  const userText = [...body.messages].reverse().find(message => message.role === "user")?.content ?? "";
  const toolResults = body.messages.filter(message => message.role === "tool").map(message => JSON.parse(message.content ?? "{}") as Record<string, unknown>);
  const lastResult = body.messages.at(-1)?.role === "tool" ? toolResults.at(-1) : undefined;
  if (tools.has("saveSurveyAnswers")) return surveyTurn(body, userText, lastResult);
  const date = userText.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (lastResult) {
    const openings = lastResult.openings as Array<{ startsAt: string; displayTime: string }> | undefined;
    if (/book it/i.test(userText) && openings?.[0] && tools.has("bookAppointment")) {
      return { kind: "tool", name: "bookAppointment", arguments: { serviceName: "Drain cleaning", startsAt: openings[0].startsAt, contactName: "Sam Lee", contactPhone: "+14165550100" } };
    }
    if (openings) return { kind: "text", text: openings[0] ? `I have ${openings[0].displayTime} open.` : "Nothing is open that day." };
    if (lastResult.appointmentId) return { kind: "text", text: "You're booked. See you then." };
    if (lastResult.inboxItemId) return { kind: "text", text: "I've passed your request to the team." };
    // The link shows under the reply: the stand-in, like the model, never writes it.
    if (typeof lastResult.worksUntil === "string") return { kind: "text", text: `Here it is. The link works until ${lastResult.worksUntil}.` };
    if (Array.isArray(lastResult.matches)) return { kind: "text", text: knowledgeLinkReply(lastResult.matches as Array<{ title: string; url?: string; text: string }>) };
    return { kind: "text", text: "That didn't work." };
  }
  if (date && tools.has("findAvailability")) return { kind: "tool", name: "findAvailability", arguments: { serviceName: "Drain cleaning", date, preferredTime: "09:00" } };
  const packageName = body.tools?.find(tool => tool.function.name === "shareInfoPackageLink")?.function.parameters?.properties?.packageName?.enum?.[0];
  if (packageName && /\bpackage\b/i.test(userText)) return { kind: "tool", name: "shareInfoPackageLink", arguments: { packageName, request: "asked", language: french ? "fr" : "en", evidence: userText } };
  if (tools.has("searchKnowledge") && /\b(link|documentation)\b/i.test(userText)) return { kind: "tool", name: "searchKnowledge", arguments: { query: userText } };
  if (date && tools.has("requestAppointment")) return { kind: "tool", name: "requestAppointment", arguments: { serviceName: "Drain cleaning", preferredTime: `${date} morning`, callerName: "Sam Lee", callbackPhone: "+14165550100" } };
  return { kind: "text", text: french ? "Nous sommes ouverts en semaine." : "We are open weekdays." };
}

export async function startWidgetProvider(): Promise<{ server: Server; requests: string[] }> {
  const requests: string[] = [];
  const answer = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? "/", "http://localhost:18090");
    if (url.pathname === "/widget-host") {
      const key = url.searchParams.get("key") ?? "";
      // Dashboard keys look like `wk_live_<base64url>`; seeded test keys are lowercase with dashes.
      if (!/^[A-Za-z0-9_-]+$/.test(key)) { response.writeHead(400).end(); return; }
      response.setHeader("content-type", "text/html");
      const adminOrigin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000").origin;
      response.end(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><h1>Disposable widget host</h1><script src="${adminOrigin}/embed.js" data-base-url="${adminOrigin}" data-widget-key="${key}"></script></body></html>`);
      return;
    }
    if (url.pathname !== "/v1/chat/completions" || request.headers.authorization !== "Bearer local-widget-certification") { response.writeHead(404).end(); return; }
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as ChatRequest;
    requests.push(body.model);
    const turn = scriptedTurn(body);
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const base = { id: "chatcmpl-local-fixture", object: "chat.completion.chunk", created: 1788532200, model: body.model };
    const usage = { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 };
    if (turn.kind === "tool") {
      response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: `call_${requests.length}`, type: "function", function: { name: turn.name, arguments: JSON.stringify(turn.arguments) } }] }, finish_reason: null }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage })}\n\n`);
    } else {
      response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: turn.text.slice(0, 10) }, finish_reason: null }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content: turn.text.slice(10) }, finish_reason: null }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage })}\n\n`);
    }
    response.end("data: [DONE]\n\n");
  };
  // A rejection here would end the whole fixture process, taking the run's other
  // tests with it, so a request that fails fails on its own.
  const server = createServer((request, response) => {
    void answer(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(18090, "0.0.0.0", resolve); });
  return { server, requests };
}
