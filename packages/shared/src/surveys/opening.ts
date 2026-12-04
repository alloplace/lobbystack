// How a survey's conversation opens on a call (docs/features/surveys.md). A
// call's opening is said word for word, by the voice model or from a
// recording, so it is fixed text: the survey's own opening, the notice that
// an AI is asking and that the call is recorded (callOpening in
// callTranscripts.ts joins them), then the question below in the language the
// call opens in.
//
// The question is there for two reasons. The voice model waits for the caller
// after an opening, so an opening that ends on a statement leaves the call
// silent. And it is where someone who doesn't want to take part says so,
// before any question is asked.

import type { RuntimeLocale } from "../locales";

/** What a survey call's opening ends with: a short question that asks the caller to start. */
export const surveyStartQuestions: Record<RuntimeLocale, string> = {
  en: "Shall we start?",
  es: "¿Empezamos?",
  fr: "Pouvons-nous commencer ?",
  de: "Können wir anfangen?",
  hi: "क्या हम शुरू करें?",
  ja: "始めてもよろしいでしょうか。",
  ko: "시작해도 될까요?",
  pt: "Podemos começar?",
  zh: "可以开始了吗？",
  it: "Possiamo iniziare?",
  uk: "Можемо починати?",
  ru: "Можем начинать?",
  ar: "هل نبدأ؟",
};
