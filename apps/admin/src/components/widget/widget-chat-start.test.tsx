// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it } from "vitest";

import { emptySurveyDefinition, surveyChatCard } from "@lobbystack/shared";

import { createI18nInstance } from "@/i18n";
import { resourcesForRoute } from "@/lib/i18n-resources";
import type { SupportedLocale } from "@/lib/locale";
import { routeNamespaces } from "@/lib/route-namespaces";

import { WidgetChatStart } from "./widget-chat-start";

afterEach(cleanup);

// What the server sends the widget about a survey, made the way its settings route makes it.
const definition = { ...emptySurveyDefinition(), purpose: "How your visit went", audience: "the store's manager", opening: "Thanks for taking our visit survey.", maxMinutes: 2 };
const survey = surveyChatCard(definition);

type Props = ComponentProps<typeof WidgetChatStart>;
const ordinary: Props = { empty: true, voice: false, inCall: false };
const starting: Props = { ...ordinary, survey };

/** The start of a chat with the words the widget's own page loads, so a key that page doesn't ship shows as a key. */
function start(props: Props, locale: SupportedLocale = "en") {
  const instance = createI18nInstance({ locale, resources: resourcesForRoute(locale, routeNamespaces("/embed/widget-key")) });
  const ui = (next: Props) => <I18nextProvider i18n={instance}><WidgetChatStart {...next} /></I18nextProvider>;
  const view = render(ui(props));
  return { ...view, show: (next: Props) => view.rerender(ui(next)) };
}

const card = () => screen.queryByRole("region", { name: /./ });

describe("the start of an ordinary chat", () => {
  it("welcomes the visitor and shows the receptionist's greeting, until the first message", () => {
    const { container, show } = start({ ...ordinary, greeting: "Welcome to Acme!" });
    expect(screen.getByText("Hi there! How can we help today?")).toBeTruthy();
    expect(screen.getByText("Welcome to Acme!")).toBeTruthy();
    expect(card()).toBeNull();

    show({ ...ordinary, greeting: "Welcome to Acme!", empty: false });
    expect(container.textContent).toBe("");
  });

  it("shows the welcome alone when the receptionist has no greeting", () => {
    const { container } = start(ordinary);
    expect(container.textContent).toBe("Hi there! How can we help today?");
  });
});

describe("the start of a chat that runs a survey", () => {
  it("says what the survey is for, how long it takes and who reads the answers, and that an AI asks", () => {
    const { container } = start(starting);
    const shown = screen.getByRole("region", { name: "Survey" });
    expect([...shown.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "Survey",
      "How your visit went",
      "Takes about 2 minutes",
      "Who reads your answers: the store's manager",
      "An AI assistant asks the questions and saves your answers. You can skip a question or stop at any time.",
    ]);
    // The survey takes the welcome's place, and nothing of its questions is here to show.
    expect(container.textContent).not.toContain("How can we help");
  });

  it("shows the survey's opening as the chat's first message, ending with the question whether to start", () => {
    start(starting);
    const opening = screen.getByText("Thanks for taking our visit survey. Shall we start?");
    // Drawn as the receptionist's messages are, on the left.
    expect(opening.parentElement?.className).toContain("bg-zinc-100");
    expect(opening.parentElement?.parentElement?.className).toContain("items-start");
    // The card comes first, so the opening is the last thing above the message box.
    expect(card()!.compareDocumentPosition(opening) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says how to answer by voice only when the chat has its call button, naming the button", () => {
    const { show } = start(starting);
    expect(screen.queryByText(/by voice/)).toBeNull();

    show({ ...starting, voice: true });
    expect(screen.getByText("To answer by voice, tap “Say Allo!” above. To type, reply below.")).toBeTruthy();
  });

  it("says how long the answers are kept when the settings say so, and nothing about it when they don't", () => {
    const { show } = start(starting);
    expect(screen.queryByText(/kept for/)).toBeNull();

    show({ ...starting, survey: surveyChatCard(definition, 13) });
    const shown = screen.getByRole("region", { name: "Survey" });
    // Under the line that says an AI asks, and above the way to answer by voice.
    expect([...shown.querySelectorAll("p")].map((line) => line.textContent).slice(4)).toEqual([
      "An AI assistant asks the questions and saves your answers. You can skip a question or stop at any time.",
      "Your answers are kept for 13 months, then deleted.",
    ]);
    show({ ...starting, voice: true, survey: surveyChatCard(definition, 13) });
    expect([...screen.getByRole("region", { name: "Survey" }).querySelectorAll("p")].map((line) => line.textContent).slice(5)).toEqual([
      "Your answers are kept for 13 months, then deleted.",
      "To answer by voice, tap “Say Allo!” above. To type, reply below.",
    ]);
  });

  it.each([
    ["fr", 13, "Vos réponses sont conservées 13 mois, puis supprimées."],
    ["es", 13, "Sus respuestas se conservan 13 meses y después se eliminan."],
    ["es", 1, "Sus respuestas se conservan 1 mes y después se eliminan."],
    ["sr", 13, "Vaši odgovori se čuvaju 13 meseci, a zatim se brišu."],
    ["sr", 3, "Vaši odgovori se čuvaju 3 meseca, a zatim se brišu."],
    ["sr", 1, "Vaši odgovori se čuvaju 1 mesec, a zatim se brišu."],
    ["en", 1, "Your answers are kept for 1 month, then deleted."],
  ] as const)("says it in the widget's language, %s, with the form %i months takes", (locale, months, line) => {
    start({ ...starting, survey: surveyChatCard(definition, months) }, locale);
    expect(screen.getByText(line)).toBeTruthy();
  });

  it("counts one minute as one", () => {
    start({ ...starting, survey: surveyChatCard({ ...definition, maxMinutes: 1 }) });
    expect(screen.getByText("Takes about 1 minute")).toBeTruthy();
  });

  it.each([
    ["fr", "Sondage", "Dure environ 2 minutes", "Qui lit vos réponses : the store's manager", "Thanks for taking our visit survey. Pouvons-nous commencer ?", "Pour répondre de vive voix, touchez « Dites Allo ! » ci-dessus. Pour écrire, répondez ci-dessous."],
    ["es", "Encuesta", "Dura alrededor de 2 minutos", "Quién lee sus respuestas: the store's manager", "Thanks for taking our visit survey. ¿Empezamos?", "Para responder de viva voz, toque «¡Diga Allo!» arriba. Para escribir, responda abajo."],
    ["sr", "Anketa", "Traje oko 2 minuta", "Ko čita Vaše odgovore: the store's manager", "Thanks for taking our visit survey. Da počnemo?", "Da odgovorite glasom, dodirnite „Recite Allo!“ iznad. Da pišete, odgovorite ispod."],
  ] as const)("is in the widget's language, %s, with the survey's own words as its owner wrote them", (locale, label, minutes, audience, opening, voiceHint) => {
    start({ ...starting, voice: true }, locale);
    const shown = screen.getByRole("region", { name: label });
    expect([...shown.querySelectorAll("p")].map((line) => line.textContent).slice(0, 4)).toEqual([label, "How your visit went", minutes, audience]);
    expect(screen.getByText(voiceHint)).toBeTruthy();
    expect(screen.getByText(opening)).toBeTruthy();
    // No key of the card is left untranslated.
    expect(shown.textContent).not.toMatch(/survey\.|chat\./);
  });

  it.each([[1, "Traje oko 1 minut"], [3, "Traje oko 3 minuta"], [5, "Traje oko 5 minuta"], [15, "Traje oko 15 minuta"]] as const)("counts %i in Serbian with the form the number takes", (minutes, line) => {
    start({ ...starting, survey: surveyChatCard({ ...definition, maxMinutes: minutes }) }, "sr");
    expect(screen.getByText(line)).toBeTruthy();
  });

  it("keeps the opening above the visitor's answers once they have written, and takes the card away", () => {
    const { show } = start(starting);
    show({ ...starting, empty: false });
    expect(card()).toBeNull();
    expect(screen.getByText("Thanks for taking our visit survey. Shall we start?")).toBeTruthy();
  });

  it("shows neither in a chat that opens with messages: its visitor read the opening on an earlier visit, or the chat was never the survey", () => {
    const { container, show } = start({ ...starting, empty: false });
    expect(container.textContent).toBe("");
    // Nor once more messages arrive.
    show({ ...starting, empty: false, voice: true });
    expect(container.textContent).toBe("");
  });

  it("stays out of a call's way: a call says the opening itself", () => {
    const { container, show } = start({ ...starting, voice: true });
    expect(card()).toBeTruthy();

    show({ ...starting, voice: true, inCall: true });
    expect(container.textContent).toBe("");

    // A visitor who then types gets the opening back above their message, without the card.
    show({ ...starting, voice: true, inCall: true, empty: false });
    expect(card()).toBeNull();
    expect(screen.getByText("Thanks for taking our visit survey. Shall we start?")).toBeTruthy();
  });

  it("shows nothing of the survey while a call's captions are on screen from the start", () => {
    const { container, show } = start({ ...starting, inCall: true });
    expect(container.textContent).toBe("");
    // The page never showed the opening, so a typed message doesn't bring it.
    show({ ...starting, inCall: true, empty: false });
    expect(container.textContent).toBe("");
  });

  it("copes with a server that says less: no opening in the widget's language, no purpose, no audience", () => {
    const partial = { ...survey, purpose: "", audience: "", openings: { en: "Thanks for taking our survey. Shall we start?" } } as unknown as typeof survey;
    start({ ...starting, survey: partial }, "sr");
    const shown = screen.getByRole("region", { name: "Anketa" });
    expect([...shown.querySelectorAll("p")].map((line) => line.textContent).slice(0, 2)).toEqual(["Anketa", "Traje oko 2 minuta"]);
    expect(screen.getByText("Thanks for taking our survey. Shall we start?")).toBeTruthy();
  });

  it("returns to an ordinary chat's welcome when the settings stop naming a survey, as once it is paused", () => {
    const { show } = start(starting);
    show(ordinary);
    expect(card()).toBeNull();
    expect(screen.getByText("Hi there! How can we help today?")).toBeTruthy();
  });
});
