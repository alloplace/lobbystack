import { surveyAnswerValue, surveyKeypadMayContinue, surveyKeypadValue, type SurveyAnswerSource, type SurveyAnswerState, type SurveyAnswerStatus, type SurveyAnswerValue } from "./answers";
import { surveyOffersKeypad, surveyQuestionOffersKeypad, SURVEY_MAX_QUESTIONS, SURVEY_NPS_MAX, SURVEY_NPS_MIN, SURVEY_RATING_MAX, SURVEY_RATING_MIN, type SurveyDefinition, type SurveyQuestion } from "./definition";
import { nextSurveyQuestion, surveyQuestionApplies, type SurveyConditionContext } from "./flow";

// What a finished call's answers are, once code has checked them
// (docs/features/surveys.md). A call that runs a survey saves no answer while
// it runs: its voice model has the whole survey as a script, and nothing to
// save with. Once the call is over, a text model reads the transcript and
// proposes what became of each question (packages/agent-core/src/surveyFill.ts),
// and this module decides what is kept. A model can misread a call, and it
// can make words up, so nothing is kept on its word alone:
//
// - Every entry rests on a quote, and the quote has to be in the caller's own
//   turns, word for word. What is kept is the transcript's stretch, never the
//   model's copy of it. An entry whose quote the caller never said is left out.
// - A value has to be one its question takes (answers.ts). One that isn't is
//   kept as unclear, beside the caller's words, never rounded or guessed.
// - An answer pressed on the keypad is worked out from the keys, which the
//   transcript shows as "[pressed 7]". The model only points at them. Where
//   the same keys were pressed more than once, what it read in them says
//   which place it points at, and nothing more. A run of presses is split
//   into answers where the call split it, and the last one counts.
// - Which questions apply follows from the checked answers, in the survey's
//   order, as in a chat (flow.ts): an answer to a question the survey
//   wouldn't have asked is left out.
//
// Everything here is plain code on the survey's definition, the caller's
// turns and the proposals, so the same three always give the same answers.

/** One turn of a finished conversation: whether the respondent said it or the receptionist, and its words as the transcript has them. */
export type SurveyFillTurn = { respondent: boolean; text: string };

/** What the model that read a transcript proposes for one question: what became of it, the answer when there is one, and the respondent's words it rests on. */
export type SurveyFillProposal = {
  key: string;
  status: SurveyAnswerStatus;
  /** The answer as its question takes it, several choices as a list. Not read for a question that takes the respondent's own words, where the quote is the answer. */
  value?: unknown;
  quote?: string | null | undefined;
};

/** A checked answer read from a transcript. */
export type SurveyFillEntry = {
  key: string;
  status: Exclude<SurveyAnswerStatus, "not_asked">;
  /** Only an answered question has one. */
  value?: SurveyAnswerValue | undefined;
  /** The respondent's own words, as the transcript has them. */
  quote: string;
  /** Said aloud, or pressed on the keypad. */
  source: Extract<SurveyAnswerSource, "voice" | "keypad">;
};

/** What became of a reading's proposals, for a log: counts, and never an answer. */
export type SurveyFillCounts = {
  /** Entries kept, by what became of their question. */
  answered: number;
  unclear: number;
  declined: number;
  /** Of the unclear ones, those proposed as an answer whose value isn't one the question takes. */
  unfit: number;
  /** Proposals left out because the respondent never said their quote, or they came without one. */
  unverified: number;
  /** Proposals left out because their question doesn't apply to the answers given. */
  notApplicable: number;
  /** Proposals for a question the survey doesn't have. */
  unknown: number;
};

export type SurveyFill = {
  /** The answers to save, in the survey's order. */
  entries: SurveyFillEntry[];
  /** How far the response got: completed once every question that applies has come up, partial when some have, declined when none has. */
  status: "completed" | "partial" | "declined";
  counts: SurveyFillCounts;
};

// The worker's note of a key press in a caller's turn (agent core's
// callController.ts): one for each key, with the key, or "a key" on a call
// whose presses are masked because its business takes PINs.
const PRESS = String.raw`\[pressed ([0-9A-Za-z*#]|a key)\]`;
// Scripts written without spaces between words: each character is a word of its own here, so a quote may start and end anywhere.
const UNSPACED = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}`;
const TOKEN = new RegExp(String.raw`${PRESS}|[${UNSPACED}]|(?:(?![${UNSPACED}])[\p{L}\p{M}\p{N}])+`, "gu");
// Between two tokens of the line a quote is looked up in. No token has it: it is neither a letter nor a number.
const BETWEEN = "\u0000";

/** A word or a key press of a turn: how it compares, and where it is in the turn's text. */
type Token = { plain: string; press?: string | undefined; turn: number; start: number; end: number };

/**
 * A text as the words and key presses in it. Words compare whatever their
 * capitals, and punctuation and white space aren't part of them, so a quote
 * copied with a comma more or a capital less is still found. A key press is
 * no word: only a quote of the press itself matches it.
 */
function tokensOf(text: string, turn: number): Token[] {
  return [...text.matchAll(TOKEN)].map((match) => {
    const press = match[1];
    return { plain: press === undefined ? match[0].normalize("NFKC").toLowerCase() : `[${press}]`, press, turn, start: match.index, end: match.index + match[0].length };
  });
}

/**
 * Whether the respondent said or pressed anything a reading could rest on, in
 * their own turns. When they didn't, no quote could be found, so no entry
 * would be kept and there is nothing for a model to read.
 */
export function surveySaidAnything(said: readonly string[]): boolean {
  return said.some((turn) => tokensOf(turn, 0).length > 0);
}

/** A place the respondent said a quote: the transcript's own stretch, and the keys of its run of presses when the quote is key presses and nothing else. */
type Said = { text: string; presses?: string[] | undefined };

/**
 * The respondent's turns, in order, as something a quote can be looked up in:
 * the places it was said, the likeliest first. Words have one place, where
 * they were first said: said again, they are the same words. They are found
 * too when the caller pressed a key in the middle of them and the quote
 * leaves the press out. Key presses can
 * have several. The same keys get pressed for more than one question, and a
 * pressed answer is the whole run of presses around the quote, so a quoted
 * "[pressed 1]" is a yes where it stands alone and a 10 where a 0 follows it.
 * Each run is a place, and the runs that are the quote's keys and no more
 * come first, since a reading is told to quote all of an answer's keys.
 */
function saidIn(turns: readonly string[]): (quote: string) => Said[] {
  // One form for a letter and its accent, whichever way the transcript and the model wrote them.
  const texts = turns.map((turn) => turn.normalize("NFC"));
  const tokens = texts.flatMap(tokensOf);
  // The tokens on one line, each between two marks, so one search finds a quote's tokens and only whole ones match: "no" is not found in "know".
  const firstAt = new Map<number, number>();
  let line = BETWEEN;
  // The same line without the presses, for words the caller pressed a key in the middle of: a reading quotes the words and leaves the note out.
  const spoken: number[] = [];
  const spokenAt = new Map<number, number>();
  let spokenLine = BETWEEN;
  tokens.forEach((token, index) => {
    firstAt.set(line.length, index);
    line += token.plain + BETWEEN;
    if (token.press !== undefined) return;
    spokenAt.set(spokenLine.length, spoken.length);
    spoken.push(index);
    spokenLine += token.plain + BETWEEN;
  });
  /** The transcript's words from one token to another. A stretch that runs on from one of the respondent's turns into the next is each turn's part, a space between them. */
  const stretch = (first: number, last: number) => {
    const stretches: string[] = [];
    for (let index = first; index <= last;) {
      const turn = tokens[index]!.turn;
      let end = index;
      while (end < last && tokens[end + 1]!.turn === turn) end += 1;
      stretches.push(texts[turn]!.slice(tokens[index]!.start, tokens[end]!.end));
      index = end + 1;
    }
    return stretches.join(" ");
  };
  /** Whether a token and the one after it are presses of one turn. Presses in two turns had the receptionist's words between them. */
  const runsOn = (index: number) => {
    const [token, next] = [tokens[index], tokens[index + 1]];
    return token?.press !== undefined && next?.press !== undefined && token.turn === next.turn;
  };
  return (quote) => {
    const wanted = tokensOf(quote.normalize("NFC"), 0);
    if (!wanted.length) return [];
    const needle = BETWEEN + wanted.map((token) => token.plain).join(BETWEEN) + BETWEEN;
    // Only a press compares as a press, so the quote is presses and nothing else wherever it is found, or nowhere.
    const pressed = wanted.every((token) => token.press !== undefined);
    const alone: Said[] = [];
    const within: Said[] = [];
    const runs = new Set<string>();
    for (let at = line.indexOf(needle); at !== -1; at = line.indexOf(needle, at + 1)) {
      let first = firstAt.get(at + 1);
      if (first === undefined) continue;
      let last = first + wanted.length - 1;
      if (!pressed) return [{ text: stretch(first, last) }];
      const whole = !runsOn(first - 1) && !runsOn(last);
      // A pressed answer is the whole run of presses around the quote: the 1 of a 10 is not an answer.
      while (runsOn(first - 1)) first -= 1;
      while (runsOn(last)) last += 1;
      // A run the quote is in more than once is one place.
      if (runs.has(`${first}:${last}`)) continue;
      runs.add(`${first}:${last}`);
      (whole ? alone : within).push({ text: stretch(first, last), presses: tokens.slice(first, last + 1).map((token) => token.press!) });
    }
    if (alone.length || within.length || wanted.some((token) => token.press !== undefined)) return [...alone, ...within];
    // Words that are nowhere on the line may still be there with a key pressed between them. The stretch kept has the note in it, as the transcript does.
    const at = spokenLine.indexOf(needle);
    const position = at === -1 ? undefined : spokenAt.get(at + 1);
    return position === undefined ? [] : [{ text: stretch(spoken[position]!, spoken[position + wanted.length - 1]!) }];
  };
}

/** Whether the keys pressed so far are a whole answer on a call, so that the next key starts another. */
type KeysAreWhole = (keys: string) => boolean;

/**
 * How a call that ran this survey ended a pressed answer before the pound
 * key or a pause did (agent core's live/keypadAnswers.ts): as soon as no key
 * could add to it on any question that offers the keypad, so a 5 pressed
 * twice was two answers of 5 and never a 55. Undefined for a survey with no
 * such question: its calls take no keys as answers, and a run of presses
 * there is read as one number.
 */
function keysAreWholeOn(definition: SurveyDefinition): KeysAreWhole | undefined {
  return surveyOffersKeypad(definition) ? (keys) => !surveyKeypadMayContinue(definition, keys) : undefined;
}

/**
 * The keys a run of presses ends on, as a call takes them (agent core's
 * live/keypadAnswers.ts): the star key starts an answer over, the pound key
 * ends it, so does a key that makes it `whole`, and an answer that follows
 * another replaces it. A key a call takes no answer from, such as A, is left
 * out. Nothing when a press was masked, since the answer can't be read then.
 *
 * A call also ends an answer when no key follows within a few seconds, which
 * a transcript doesn't show: a 1 and, after a pause, a 0 read as a 10 here.
 */
function pressedKeys(presses: readonly string[], whole: KeysAreWhole | undefined): string {
  let keys = "";
  let answer = "";
  for (const key of presses) {
    if (key === "a key") return "";
    if (key === "*") keys = "";
    else if (key === "#") {
      answer = keys || answer;
      keys = "";
    } else if (/^[0-9]$/.test(key)) {
      keys += key;
      if (whole?.(keys)) {
        answer = keys;
        keys = "";
      }
    }
  }
  return keys || answer;
}

/**
 * The answer these keys give to a question. One that offers the keypad takes
 * them as a call does (surveyKeypadValue). One that doesn't still gets a
 * press sometimes, and the receptionist is told to take it as if the caller
 * had said it, so here it counts the same way: keys can say a number and
 * nothing else.
 */
function pressedValue(question: SurveyQuestion, keys: string): SurveyAnswerValue | undefined {
  if (surveyQuestionOffersKeypad(question)) return surveyKeypadValue(question, keys);
  return question.type === "number" || question.type === "rating" || question.type === "nps" ? surveyKeypadValue({ ...question, keypad: true }, keys) : undefined;
}

/**
 * The answers to keep from what a model read in a finished conversation.
 * `said` is the respondent's own turns, in the order they were said, and
 * `proposals` what the model made of each question. The questions are gone
 * through in the survey's order, so each is checked against the answers kept
 * before it:
 *
 * - A proposal for a question that doesn't apply to those answers is left
 *   out, and so is one whose quote the respondent never said.
 * - A question that takes the respondent's own words gets the transcript's
 *   stretch as its answer, whatever the model gave as a value.
 * - A quote that is key presses and nothing else is a pressed answer: its
 *   value comes from the keys, whatever the model read in them. Keys pressed
 *   in more than one place are taken where they give the answer the model
 *   read, or else where they are an answer of their own. A run of presses
 *   holds an answer for each time the call took one, and the last counts.
 * - An answer that isn't one its question takes is kept as unclear.
 *
 * A question proposed as not asked, or not proposed at all, gets no entry.
 */
export function surveyFill(definition: SurveyDefinition, input: { said: readonly string[]; proposals: readonly SurveyFillProposal[]; context?: SurveyConditionContext | undefined }): SurveyFill {
  const said = saidIn(input.said);
  const whole = keysAreWholeOn(definition);
  const counts: SurveyFillCounts = { answered: 0, unclear: 0, declined: 0, unfit: 0, unverified: 0, notApplicable: 0, unknown: 0 };
  const known = new Set(definition.questions.map((question) => question.key));
  const proposed = new Map<string, SurveyFillProposal>();
  for (const proposal of input.proposals.slice(0, SURVEY_MAX_QUESTIONS * 2)) {
    // The last word on a question wins when a reading names it twice.
    if (known.has(proposal.key)) proposed.set(proposal.key, proposal);
    else counts.unknown += 1;
  }
  const answers: Record<string, SurveyAnswerState> = {};
  const entries: SurveyFillEntry[] = [];
  for (const question of definition.questions) {
    const proposal = proposed.get(question.key);
    if (!proposal || (proposal.status !== "answered" && proposal.status !== "unclear" && proposal.status !== "declined")) continue;
    if (!surveyQuestionApplies(question, answers, input.context)) {
      counts.notApplicable += 1;
      continue;
    }
    const places = typeof proposal.quote === "string" ? said(proposal.quote) : [];
    // Keys pressed in more than one place: the place whose keys give the answer the model read is the one it quoted. The answer kept is the keys' all the same.
    const read = places.length > 1 && proposal.status === "answered" ? surveyAnswerValue(question, proposal.value) : undefined;
    const found = (read === undefined ? undefined : places.find((place) => place.presses && pressedValue(question, pressedKeys(place.presses, whole)) === read)) ?? places[0];
    if (!found) {
      counts.unverified += 1;
      continue;
    }
    const source = found.presses ? "keypad" : "voice";
    let status = proposal.status;
    let value: SurveyAnswerValue | undefined;
    if (status === "answered") {
      value = found.presses ? pressedValue(question, pressedKeys(found.presses, whole)) : surveyAnswerValue(question, question.type === "text" ? found.text : proposal.value);
      if (value === undefined) {
        status = "unclear";
        counts.unfit += 1;
      }
    }
    counts[status] += 1;
    answers[question.key] = status === "answered" ? { status, value } : { status };
    entries.push({ key: question.key, status, ...(status === "answered" ? { value } : {}), quote: found.text, source });
  }
  return { entries, status: !nextSurveyQuestion(definition, answers, input.context) ? "completed" : entries.length ? "partial" : "declined", counts };
}

/** A question as the model that reads a call's transcript is given it: its key, the words it was asked in, and what its answer may be and how to give it. */
export type SurveyFillQuestion = { key: string; asked: string; takes: string };

// An owner's text on one line, whatever white space it was typed with.
const flat = (text: string) => text.trim().replace(/\s+/g, " ");
const quoted = (text: string) => `"${flat(text)}"`;

function takes(question: SurveyQuestion): string {
  const keypad = surveyQuestionOffersKeypad(question);
  const pressed = keypad ? " The caller may have pressed it on the keypad." : "";
  switch (question.type) {
    case "text":
      return "Takes the caller's own words. The quote is the answer: quote all of it, and leave \"value\" null.";
    case "number": {
      const range = question.min !== undefined && question.max !== undefined ? ` from ${question.min} to ${question.max}`
        : question.min !== undefined ? ` of ${question.min} or more`
          : question.max !== undefined ? ` of ${question.max} or less` : "";
      return `Takes a number${range}. Give it in digits as "value".${keypad ? " The caller may have typed it on the keypad." : ""}`;
    }
    case "yes_no":
      return `Takes a yes or a no. Give "yes" or "no" as "value".${keypad ? " On the keypad, 1 is yes and 2 is no." : ""}`;
    case "single_choice":
    case "multiple_choice": {
      const choices = question.choices ?? [];
      // Other words people use for a choice, which the check accepts too, help the reading tell which one was meant.
      const list = choices.map((choice) => `${quoted(choice.label)}${choice.synonyms.length ? ` (also ${choice.synonyms.map(quoted).join(", ")})` : ""}`).join(", ");
      if (question.type === "multiple_choice") return `Takes one or more of these choices: ${list}. Give every choice the caller picked in "values", each written as its first name here whatever language the call was in.`;
      // A choice's key is its place in the survey, whatever order the receptionist read the choices in.
      return `Takes one of these choices: ${list}. Give the choice as "value", written as its first name here whatever language the call was in.${keypad ? ` On the keypad: ${choices.map((choice, index) => `${index + 1} for ${quoted(choice.label)}`).join(", ")}.` : ""}`;
    }
    case "rating":
      return `Takes a whole number from ${SURVEY_RATING_MIN} to ${SURVEY_RATING_MAX}. Give it in digits as "value".${pressed}`;
    case "nps":
      return `Takes a whole number from ${SURVEY_NPS_MIN} to ${SURVEY_NPS_MAX}. Give it in digits as "value".${pressed}`;
    case "date":
      return "Takes a date. Give it as \"value\", written YYYY-MM-DD. Work out a day such as \"next Friday\" from the day of the call.";
  }
}

/**
 * The survey's questions for the model that reads a finished call, in the
 * survey's order. Only what the survey's owner wrote is in them. Which
 * question applies to which answers isn't: the code decides that from the
 * checked answers (surveyFill).
 */
export function surveyFillQuestions(definition: SurveyDefinition): SurveyFillQuestion[] {
  return definition.questions.map((question) => ({ key: question.key, asked: flat(question.ask), takes: takes(question) }));
}
