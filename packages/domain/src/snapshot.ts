import type {
  BusinessContextSnapshot,
  AgentRuleSummary,
  ClosureWindow,
  HoursWindow,
  KnowledgeSnippet,
  ServiceSummary,
  SnapshotKnowledgeDocument,
  SnapshotReceptionist,
  SnapshotInfoPackage,
  SnapshotSurvey,
  TransferPolicy,
  AppointmentChangePolicy,
  BookingMode,
  PublicProfileAddress,
  ArchivedReceptionist,
  InactiveListing,
} from "@lobbystack/shared";
import { locationPlace, MAX_DIGEST_DOCUMENTS_PER_RECEPTIONIST, MAX_OTHER_RECEPTIONISTS_IN_PROMPT, MAX_SNIPPETS_PER_RECEPTIONIST, receptionistMayUse, receptionistsAreListings, RULE_CONTENT_CALL_MAX_LENGTH, RULE_TITLE_MAX_LENGTH, RULES_CALL_MAX } from "@lobbystack/shared";

import { withinKnowledgeBudget } from "./knowledgeRanking";

type SnapshotBuilderInput = {
  businessId: string;
  version: string;
  generatedAt: string;
  displayName: string;
  legalName?: string;
  timezone: string;
  defaultLocale: BusinessContextSnapshot["defaultLocale"];
  businessType: BusinessContextSnapshot["businessType"];
  telemetryEnabled?: boolean;
  greeting: string;
  recordingNotice?: boolean;
  tone: string;
  bookingPolicy: string;
  voiceInstructions?: string;
  smsInstructions?: string;
  chatInstructions?: string;
  summary: string;
  hours: Array<HoursWindow>;
  closures: Array<ClosureWindow>;
  services: Array<ServiceSummary>;
  rules?: Array<AgentRuleSummary>;
  snippets: Array<KnowledgeSnippet>;
  knowledgeDigest?: string;
  transferPolicy: TransferPolicy;
  appointmentChangePolicy?: AppointmentChangePolicy;
  bookingMode?: BookingMode;
  phoneNumber?: string;
  smsNumber?: string;
  email?: string;
  /** Every receptionist that isn't archived, the default first; the fields above are the default's. */
  receptionists?: Array<SnapshotReceptionist>;
  /** Text entries other receptionists use that `snippets`, the default's, leaves out. */
  extraSnippets?: Array<KnowledgeSnippet>;
  /** The documents the receptionists' digests list, newest first. */
  knowledgeDocuments?: Array<SnapshotKnowledgeDocument>;
  /** The running surveys the receptionists' surveyId names, each once. */
  surveys?: Array<SnapshotSurvey>;
  /** The info packages the receptionists' infoPackageIds name, each once. */
  infoPackages?: Array<SnapshotInfoPackage>;
  publicPageUrl?: string;
  /** The business page's address while the page is published, which receptionists without a location of their own give. */
  businessAddress?: PublicProfileAddress;
  /** Where receptionists are listings: the archived ones, newest first, for a view to name. */
  archivedReceptionists?: Array<ArchivedReceptionist>;
};

/** How a view is cut: whether receptionists are listings, and the listing an entry point named when another answers for it. */
export type ReceptionistViewOptions = {
  /** Defaults to the deployment's brand (receptionistsAreListings). */
  listings?: boolean;
  /** The receptionist a QR sign, a page or a number named, when the view is another's: a paused or archived listing gives the view its inactiveListing. */
  cameFromReceptionistId?: string | null | undefined;
};

export const MAX_AGENT_RULES_PER_SNAPSHOT = RULES_CALL_MAX;
export const MAX_AGENT_RULE_TITLE_CHARS = RULE_TITLE_MAX_LENGTH;
export const MAX_AGENT_RULE_CONTENT_CHARS = RULE_CONTENT_CALL_MAX_LENGTH;
// Knowledge search matches all of these; prompts list only the top few (agent-core's PROMPT_MAX_FAQS).
export const MAX_KNOWLEDGE_SNIPPETS_PER_SNAPSHOT = MAX_SNIPPETS_PER_RECEPTIONIST;

/** Tokens the knowledge digest, the list of documents a prompt names as topics, may take. */
export const KNOWLEDGE_DIGEST_TOKENS = 1_600;

/**
 * The instructions for each channel: the receptionist's own, or the ones the
 * snapshot writes from its tone when it has none.
 */
export function channelInstructions(input: { displayName: string; timezone: string; tone: string; voiceInstructions?: string | null | undefined; smsInstructions?: string | null | undefined; chatInstructions?: string | null | undefined }): { voiceInstructions: string; smsInstructions: string; chatInstructions: string } {
  const commonConstraints = [
    `You are the AI receptionist for ${input.displayName}.`,
    `Use the business timezone ${input.timezone}.`,
    "Use structured business facts as the source of truth for hours, services, and transfer rules.",
    "Never promise a booking until the booking tool confirms success.",
  ].join(" ");
  return {
    voiceInstructions: input.voiceInstructions ?? `${commonConstraints} Speak in a ${input.tone} tone. Keep answers concise and helpful.`,
    smsInstructions: input.smsInstructions ?? `${commonConstraints} Reply clearly in SMS form. Ask one follow-up question at a time.`,
    chatInstructions: input.chatInstructions ?? `${commonConstraints} Be friendly and concise. Use short paragraphs and plain language.`,
  };
}

/** The knowledge digest: one JSON line per document, newest first, within its token budget. */
export function knowledgeDigestOf(documents: ReadonlyArray<Pick<SnapshotKnowledgeDocument, "title" | "sourceUrl" | "tags" | "revision">>): string {
  const rows = documents.map(({ title, sourceUrl, tags, revision }) => ({ title, sourceUrl, tags, revision }));
  return withinKnowledgeBudget(rows, KNOWLEDGE_DIGEST_TOKENS, (row) => JSON.stringify(row)).map((row) => JSON.stringify(row)).join("\n");
}

export function buildBusinessContextSnapshot(
  input: SnapshotBuilderInput,
): BusinessContextSnapshot {
  const instructions = channelInstructions(input);

  return {
    businessId: input.businessId,
    version: input.version,
    generatedAt: input.generatedAt,
    displayName: input.displayName,
    ...(input.legalName ? { legalName: input.legalName } : {}),
    timezone: input.timezone,
    defaultLocale: input.defaultLocale,
    businessType: input.businessType,
    ...(input.telemetryEnabled !== undefined ? { telemetryEnabled: input.telemetryEnabled } : {}),
    greeting: input.greeting,
    recordingNotice: input.recordingNotice ?? true,
    ...instructions,
    summary: input.summary,
    bookingPolicy: input.bookingPolicy,
    knowledgeDigest: input.knowledgeDigest ?? "",
    transferPolicy: input.transferPolicy,
    ...(input.appointmentChangePolicy ? { appointmentChangePolicy: input.appointmentChangePolicy } : {}),
    ...(input.bookingMode ? { bookingMode: input.bookingMode } : {}),
    hours: input.hours,
    closures: input.closures,
    services: input.services,
    rules: (input.rules ?? [])
      .slice()
      .sort((left, right) => left.order - right.order)
      .slice(0, MAX_AGENT_RULES_PER_SNAPSHOT)
      .map((rule) => ({
        ...rule,
        title: rule.title.slice(0, MAX_AGENT_RULE_TITLE_CHARS),
        content: rule.content.slice(0, MAX_AGENT_RULE_CONTENT_CHARS),
      })),
    knowledgeSnippets: input.snippets
      .slice()
      .sort((left, right) => right.priority - left.priority)
      .slice(0, MAX_KNOWLEDGE_SNIPPETS_PER_SNAPSHOT),
    contactChannels: {
      ...(input.phoneNumber ? { phoneNumber: input.phoneNumber } : {}),
      ...(input.smsNumber ? { smsNumber: input.smsNumber } : {}),
      ...(input.email ? { email: input.email } : {}),
    },
    ...(input.receptionists?.length ? { receptionists: input.receptionists } : {}),
    ...(input.extraSnippets?.length ? { extraKnowledgeSnippets: input.extraSnippets } : {}),
    ...(input.knowledgeDocuments ? { knowledgeDocuments: input.knowledgeDocuments } : {}),
    ...(input.surveys?.length ? { surveys: input.surveys } : {}),
    ...(input.infoPackages?.length ? { infoPackages: input.infoPackages } : {}),
    ...(input.publicPageUrl ? { publicPageUrl: input.publicPageUrl } : {}),
    ...(input.businessAddress ? { businessAddress: input.businessAddress } : {}),
    ...(input.archivedReceptionists?.length ? { archivedReceptionists: input.archivedReceptionists } : {}),
  };
}

/**
 * One receptionist's view of a stored snapshot, in the shape calls and chats
 * have always read: its own greeting, instructions, booking and transfer
 * settings and language, the settings every receptionist shares, its text
 * entries and the documents it may use, its name, and the other listed
 * receptionists it can send visitors to (12 at most, in the Receptionists
 * page's order). A receptionist that is paused, archived or unknown gets the
 * default's view, as its entry points answer as the default; so does null. A
 * snapshot built before receptionists is already the default's view. Nothing
 * about other receptionists' settings, entries, surveys or info packages is
 * left in the view: a receptionist's packages are `packagesOffered`.
 *
 * A receptionist that runs a survey gets it as `survey`, and its view always
 * says the recording notice: a survey tells every respondent that it is an AI
 * and that the conversation is recorded, whatever the business chose for its
 * other calls. The default receptionist never runs one.
 *
 * Its `location` is its own, with its summary, or else the business page's
 * address while the page is published, without one and marked
 * `fromBusiness`, so its prompts give it as the business's address rather
 * than as where this receptionist is; the other receptionists
 * it lists say where they are only when they have a location of their own.
 * Its `hours` are its own when it has them, marked `ownHours`, so its prompts,
 * getBusinessHours, openings, transfers and live chat follow them, and its
 * prompts say they win over the business's hours in an FAQ or the summary;
 * the default's are always the business's.
 *
 * Where receptionists are listings (receptionistsAreListings), a view is
 * marked `listing`, gives only its own location, never the business page's,
 * and leaves documents chosen only for archived listings to nobody. When a
 * paused or archived listing's entry point brought the person, named as the
 * receptionist or as `cameFromReceptionistId`, the default's view names that
 * listing as `inactiveListing`, so it says so rather than answer for its own
 * home.
 */
export function snapshotForReceptionist(snapshot: BusinessContextSnapshot, receptionistId?: string | null, options: ReceptionistViewOptions = {}): BusinessContextSnapshot {
  const { receptionists, extraKnowledgeSnippets, knowledgeDocuments, surveys, infoPackages, businessAddress, archivedReceptionists, listing: viewListing, inactiveListing: viewInactive, location: viewLocation, ownHours: viewOwnHours, receptionist: _receptionist, otherReceptionists: _others, moreReceptionists: _more, survey: _survey, packagesOffered: _offered, ...base } = snapshot;
  const listings = options.listings ?? receptionistsAreListings();
  // A listing never borrows the business's address. A borrowed one is marked, so the prompts call it the business's.
  const businessLocation = businessAddress && !listings ? { address: businessAddress, fromBusiness: true as const } : undefined;
  const marks = listings ? { listing: true } : {};
  const fallback = receptionists?.find((entry) => entry.isDefault) ?? receptionists?.[0];
  if (!receptionists || !fallback) {
    // A snapshot from before receptionists, or a view already cut, keeps the place it has, and a cut view its note.
    const location = viewLocation ?? businessLocation;
    return { ...base, ...(location ? { location } : {}), ...marks, ...(viewOwnHours ? { ownHours: true } : {}), ...(listings && viewInactive ? { inactiveListing: viewInactive } : {}) };
  }
  const named = receptionistId ? receptionists.find((entry) => entry.id === receptionistId) : undefined;
  const chosen = named?.status === "active" ? named : fallback;
  // Only the default listing answers for another: an active listing a page or widget names answers for itself.
  const inactiveListing = listings && chosen === fallback ? inactiveListingFor([receptionistId, options.cameFromReceptionistId], { answeringId: chosen.id, candidates: inactiveListingCandidates(receptionists, archivedReceptionists) }) : undefined;
  const entries = new Map([...(base.knowledgeSnippets ?? []), ...(extraKnowledgeSnippets ?? [])].map((entry) => [entry.id, entry]));
  const knowledgeSnippets = chosen.snippetIds.flatMap((id) => {
    const entry = entries.get(id);
    return entry ? [entry] : [];
  });
  const knowledgeDigest = knowledgeDocuments
    ? knowledgeDigestOf(knowledgeDocuments.filter((document) => receptionistMayUse(chosen, document, { listings })).slice(0, MAX_DIGEST_DOCUMENTS_PER_RECEPTIONIST))
    : base.knowledgeDigest;
  const listedOthers = receptionists.filter((entry) => entry.id !== chosen.id && entry.listed && entry.status === "active");
  const otherReceptionists = listedOthers.slice(0, MAX_OTHER_RECEPTIONISTS_IN_PROMPT).map((entry) => {
    const place = entry.location ? locationPlace(entry.location.address, { withUnit: true }) : null;
    return { name: entry.name, description: entry.description, ...(entry.pageUrl ? { pageUrl: entry.pageUrl } : {}), ...(place ? { place } : {}) };
  });
  const location = chosen.location ?? businessLocation;
  const survey = chosen.isDefault || !chosen.surveyId ? undefined : surveys?.find((entry) => entry.id === chosen.surveyId);
  const packagesOffered = (chosen.infoPackageIds ?? []).flatMap((id) => infoPackages?.filter((entry) => entry.id === id) ?? []);
  return {
    ...base,
    defaultLocale: chosen.locale ?? base.defaultLocale,
    greeting: chosen.greeting,
    voiceInstructions: chosen.voiceInstructions,
    smsInstructions: chosen.smsInstructions,
    chatInstructions: chosen.chatInstructions,
    bookingPolicy: chosen.bookingPolicy,
    bookingMode: chosen.bookingMode,
    transferPolicy: chosen.transferPolicy,
    // Its own opening hours, when it has them, marked so its prompts say they win. The default answers for the business, by its hours.
    ...(chosen.hours?.length && !chosen.isDefault ? { hours: chosen.hours, ownHours: true } : {}),
    knowledgeSnippets,
    knowledgeDigest,
    ...(location ? { location } : {}),
    ...marks,
    ...(inactiveListing ? { inactiveListing } : {}),
    receptionist: { id: chosen.id, name: chosen.name, description: chosen.description, isDefault: chosen.isDefault },
    ...(otherReceptionists.length ? { otherReceptionists } : {}),
    ...(listedOthers.length > otherReceptionists.length ? { moreReceptionists: listedOthers.length - otherReceptionists.length } : {}),
    ...(survey ? { survey, recordingNotice: true } : {}),
    ...(packagesOffered.length ? { packagesOffered } : {}),
  };
}

/** A paused or archived listing a default view can name, by its id: its name, and where it is when it had a location. */
export type InactiveListingCandidate = InactiveListing & { id: string };

/**
 * The listings a stored snapshot's default view can name as inactive: its
 * paused receptionists, then its archived ones, which the snapshot keeps
 * only where receptionists are listings. The default's stored view keeps
 * them (receptionistSnapshots), so it can name one without the snapshot.
 */
export function inactiveListingCandidates(receptionists: ReadonlyArray<SnapshotReceptionist>, archived: ReadonlyArray<ArchivedReceptionist> | undefined): InactiveListingCandidate[] {
  const paused = receptionists.filter((entry) => entry.status !== "active").map((entry) => {
    const place = entry.location ? locationPlace(entry.location.address, { withUnit: true }) : null;
    return { id: entry.id, name: entry.name, ...(place ? { place } : {}) };
  });
  return [...paused, ...(archived ?? []).map((entry) => ({ id: entry.id, name: entry.name, ...(entry.place ? { place: entry.place } : {}) }))];
}

/**
 * The first of the ids an entry point named that is one of the candidates,
 * other than the receptionist answering: by its name, and where it is.
 * Undefined when none is, as for an active listing, which answers for
 * itself, or an id the snapshot doesn't know.
 */
export function inactiveListingFor(ids: ReadonlyArray<string | null | undefined>, input: { answeringId: string; candidates: ReadonlyArray<InactiveListingCandidate> }): InactiveListing | undefined {
  for (const id of ids) {
    if (!id || id === input.answeringId) continue;
    const found = input.candidates.find((entry) => entry.id === id);
    if (found) return { name: found.name, ...(found.place ? { place: found.place } : {}) };
  }
  return undefined;
}
