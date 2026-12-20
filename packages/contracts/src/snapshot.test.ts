import { describe, expect, it } from "vitest";
import { snapshotSchema } from "./index";
const snapshot = {
  businessId: "00000000-0000-4000-8000-000000000001", version: "1", generatedAt: "2026-09-05T12:00:00Z", displayName: "Clinic", timezone: "UTC", defaultLocale: "en", businessType: "clinic", greeting: "Hello", voiceInstructions: "", smsInstructions: "", chatInstructions: "", summary: "", bookingPolicy: "", knowledgeDigest: "", transferPolicy: { mode: "on_urgent", transferNumber: "+14165550100" }, hours: [], closures: [], services: [], contactChannels: {},
};
describe("voice policy snapshot contract", () => {
  it("preserves stored appointment restrictions through transport parsing", () => {
    const policy = { enabled: true, allowCancel: false, allowReschedule: true, verificationMode: "otp_required" };
    const parsed = snapshotSchema.parse({ ...snapshot, appointmentChangePolicy: policy });
    expect(parsed.appointmentChangePolicy).toEqual(policy);
    expect(parsed.transferPolicy.mode).toBe("on_urgent");
  });
  it("keeps the keypad PIN mode, so calls ask for the caller's PIN", () => {
    const policy = { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "passcode_required" };
    expect(snapshotSchema.parse({ ...snapshot, appointmentChangePolicy: policy }).appointmentChangePolicy).toEqual(policy);
  });
  it("keeps the booking mode so browser calls don't offer bookings the backend won't make", () => {
    expect(snapshotSchema.parse({ ...snapshot, bookingMode: "request" }).bookingMode).toBe("request");
  });
  it("keeps the switch for what calls say about AI and recording, so a call doesn't say it once turned off", () => {
    expect(snapshotSchema.parse({ ...snapshot, recordingNotice: false }).recordingNotice).toBe(false);
    // Snapshots built before the switch have none, and their calls say it.
    expect(snapshotSchema.parse(snapshot)).not.toHaveProperty("recordingNotice");
  });
  it("rejects unknown transfer and appointment verification modes", () => {
    expect(snapshotSchema.safeParse({ ...snapshot, transferPolicy: { mode: "unknown" } }).success).toBe(false);
    expect(snapshotSchema.safeParse({ ...snapshot, appointmentChangePolicy: { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "skip" } }).success).toBe(false);
  });
});

describe("receptionists in the snapshot contract", () => {
  const receptionist = {
    id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all",
    greeting: "Hello", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: ["s1"],
  };
  const store = { ...receptionist, id: "00000000-0000-4000-8000-0000000000a2", name: "Gastown", description: "Gastown orders", pageUrl: "https://demo.example/profile/cafe/gastown", isDefault: false, status: "paused", order: 1, locale: "fr", knowledgeScope: "audience", snippetIds: ["s1", "s2"] };
  const stored = {
    ...snapshot,
    knowledgeSnippets: [{ id: "s1", title: "Hours", content: "9 to 5", tags: [], priority: 1 }],
    extraKnowledgeSnippets: [{ id: "s2", title: "Gastown parking", content: "Behind the store", tags: [], priority: 0 }],
    knowledgeDocuments: [{ title: "Menu", sourceUrl: null, tags: [], revision: 2, audience: "chosen", receptionistIds: [store.id] }],
    receptionists: [receptionist, store],
    publicPageUrl: "https://demo.example/profile/cafe",
  };

  // A web call parses the stored snapshot before cutting its receptionist's view, so nothing may be dropped.
  it("keeps every receptionist, the entries only some use, and the documents' audiences through parsing", () => {
    expect(snapshotSchema.parse(stored)).toEqual(stored);
  });

  it("keeps a cut view's receptionist and the others it can send visitors to", () => {
    const view = { ...snapshot, receptionist: { id: store.id, name: "Gastown", description: "Gastown orders", isDefault: false }, otherReceptionists: [{ name: "Front desk", description: "" }], moreReceptionists: 3 };
    expect(snapshotSchema.parse(view)).toEqual(view);
  });

  // A web call parses the stored snapshot, so a location dropped here would never reach its prompt.
  it("keeps each receptionist's location, the business page's address and a cut view's place through parsing", () => {
    const address = { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" };
    const withLocations = { ...stored, receptionists: [receptionist, { ...store, location: { address, summary: "Corner unit." } }], businessAddress: { ...address, line2: null } };
    expect(snapshotSchema.parse(withLocations)).toEqual(withLocations);
    const view = { ...snapshot, location: { address }, otherReceptionists: [{ name: "Gastown", description: "", place: "100 Sample Street, Vancouver" }] };
    expect(snapshotSchema.parse(view)).toEqual(view);
    // A view that borrows the business page's address says so, or its prompts would give it the location's precedence.
    const borrowed = { ...snapshot, location: { address, fromBusiness: true } };
    expect(snapshotSchema.parse(borrowed)).toEqual(borrowed);
    expect(snapshotSchema.safeParse({ ...view, location: { address, summary: "x".repeat(2_001) } }).success).toBe(false);
  });

  // The listing card's facts reach the prompt only through parsing too.
  it("keeps a location's listing details, and refuses a status or units nobody uses", () => {
    const address = { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" };
    const listing = { listPrice: 1_299_000, listPriceCurrency: "CAD", standardStatus: "active", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 1_150.5, livingAreaUnits: "square_feet", yearBuilt: 2015, listingId: "R1234567" };
    const withDetails = { ...stored, receptionists: [receptionist, { ...store, location: { address, listing } }] };
    expect(snapshotSchema.parse(withDetails)).toEqual(withDetails);
    const view = { ...snapshot, location: { address, summary: "Corner unit.", listing: { standardStatus: "pending" } } };
    expect(snapshotSchema.parse(view)).toEqual(view);
    for (const change of [{ standardStatus: "sold" }, { livingAreaUnits: "acres" }, { bedroomsTotal: 1.5 }, { listPrice: -1 }]) {
      expect(snapshotSchema.safeParse({ ...view, location: { address, listing: { ...listing, ...change } } }).success).toBe(false);
    }
  });

  // A web call cuts its receptionist's view from the parsed snapshot, so hours dropped here would open the store when the business opens.
  it("keeps a receptionist's own opening hours through parsing, and refuses a day or time that isn't one", () => {
    const hours = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];
    const withHours = { ...stored, receptionists: [receptionist, { ...store, hours }] };
    expect(snapshotSchema.parse(withHours)).toEqual(withHours);
    // A cut view marks hours of its own, which a web call's parse must keep for its prompt's rule.
    const view = { ...snapshot, hours, ownHours: true };
    expect(snapshotSchema.parse(view)).toEqual(view);
    for (const change of [{ dayOfWeek: 7 }, { openMinutes: -1 }, { closeMinutes: 1441 }, { openMinutes: 9.5 }]) {
      expect(snapshotSchema.safeParse({ ...stored, receptionists: [receptionist, { ...store, hours: [{ ...hours[0], ...change }] }] }).success).toBe(false);
    }
  });

  // A web call's prompt keeps to one property, and names the listing an old sign came from, only through what parsing keeps.
  it("keeps a listing's view marks, the inactive listing it answers for and the archived listings to name", () => {
    const view = { ...snapshot, listing: true, inactiveListing: { name: "22 Other Road", place: "22 Other Road, Burnaby" } };
    expect(snapshotSchema.parse(view)).toEqual(view);
    const nameOnly = { ...snapshot, listing: true, inactiveListing: { name: "Sold home" } };
    expect(snapshotSchema.parse(nameOnly)).toEqual(nameOnly);
    const archived = Array.from({ length: 100 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, name: `Sold ${index}`, ...(index % 2 ? { place: `${index} Past Lane, Vancouver` } : {}) }));
    const withArchived = { ...stored, archivedReceptionists: archived };
    expect(snapshotSchema.parse(withArchived)).toEqual(withArchived);
    // The newest 100 at most, as the snapshot keeps them.
    expect(snapshotSchema.safeParse({ ...stored, archivedReceptionists: [...archived, { id: "00000000-0000-4000-8000-0000000000ff", name: "One more" }] }).success).toBe(false);
  });

  it("refuses a receptionist with an unknown status, scope or language", () => {
    for (const change of [{ status: "archived" }, { knowledgeScope: "some" }, { locale: "sr" }]) {
      expect(snapshotSchema.safeParse({ ...stored, receptionists: [{ ...store, ...change }] }).success).toBe(false);
    }
    expect(snapshotSchema.safeParse({ ...stored, knowledgeDocuments: [{ ...stored.knowledgeDocuments[0], audience: "some" }] }).success).toBe(false);
  });
});

describe("surveys in the snapshot contract", () => {
  const receptionist = {
    id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all",
    greeting: "Hello", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [],
  };
  // A definition in the shape of @lobbystack/shared's surveys/definition.ts, with every nested part a question can have.
  const survey = {
    id: "00000000-0000-4000-8000-0000000000b1",
    versionId: "00000000-0000-4000-8000-0000000000b2",
    version: 3,
    definition: {
      format: 1, purpose: "How the visit went", opening: "Thanks for calling about your visit.", audience: "the clinic's manager", closing: "Thank you.", maxMinutes: 3,
      closings: [{ when: { question: "score", operator: "at_most", value: 6 }, say: "Sorry we let you down." }],
      questions: [
        { key: "score", label: "Score", ask: "How likely are you to recommend us, from 0 to 10?", type: "nps", required: true, keypad: true, lowLabel: "not at all", highLabel: "certainly" },
        { key: "reason", label: "Reason", ask: "What went wrong?", type: "single_choice", required: false, rotateChoices: true, onlyIf: { question: "score", operator: "at_most", value: 6 }, choices: [{ key: "wait", label: "The wait", synonyms: ["waiting", "queue"] }, { key: "price", label: "The price", synonyms: [] }] },
        { key: "call_back", label: "Call back", ask: "May we call you back?", type: "yes_no", required: false, role: "follow_up_consent", sensitive: true },
      ],
    },
  };
  const surveyor = { ...receptionist, id: "00000000-0000-4000-8000-0000000000a3", name: "Visit survey", isDefault: false, order: 1, surveyId: survey.id };

  // A web call parses the stored snapshot before cutting its receptionist's view, and the cache parses it again:
  // a question, a choice or a condition dropped on the way would change what a person is asked.
  it("keeps each running survey whole, and which receptionist runs it, through parsing", () => {
    const stored = { ...snapshot, receptionists: [receptionist, surveyor], surveys: [survey] };
    expect(snapshotSchema.parse(stored)).toEqual(stored);
  });

  it("keeps a cut view's survey whole", () => {
    const view = { ...snapshot, recordingNotice: true, receptionist: { id: surveyor.id, name: surveyor.name, description: "", isDefault: false }, survey };
    expect(snapshotSchema.parse(view)).toEqual(view);
  });

  it("refuses a survey that doesn't name its version, since a response must say which questions it answered", () => {
    for (const change of [{ versionId: undefined }, { versionId: "v3" }, { version: 0 }, { version: 1.5 }, { id: "survey" }, { definition: "questions" }, { definition: undefined }]) {
      expect(snapshotSchema.safeParse({ ...snapshot, surveys: [{ ...survey, ...change }] }).success).toBe(false);
      expect(snapshotSchema.safeParse({ ...snapshot, survey: { ...survey, ...change } }).success).toBe(false);
    }
    expect(snapshotSchema.safeParse({ ...snapshot, receptionists: [{ ...surveyor, surveyId: "survey" }] }).success).toBe(false);
  });
});

describe("info packages in the snapshot contract", () => {
  const brochure = { id: "00000000-0000-4000-8000-0000000000b1", name: "Move-in package", offerWhen: "Someone asks about moving in or the elevator", contents: ["Bylaws", "Elevator booking form"] };
  const receptionist = {
    id: "00000000-0000-4000-8000-0000000000a1", name: "Front desk", description: "", isDefault: true, status: "active", listed: true, order: 0, knowledgeScope: "all",
    greeting: "Hello", voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [], infoPackageIds: [brochure.id],
  };

  // A web call parses the stored snapshot before cutting its receptionist's view, so the packages must survive it.
  it("keeps the stored packages, each receptionist's ids, and a cut view's packages through parsing", () => {
    const stored = { ...snapshot, receptionists: [receptionist], infoPackages: [brochure] };
    expect(snapshotSchema.parse(stored)).toEqual(stored);
    const view = { ...snapshot, packagesOffered: [brochure] };
    expect(snapshotSchema.parse(view)).toEqual(view);
  });

  // A website chat shows a package's download link unless the package goes by email only (migration 0173).
  it("keeps whether a chat may show a package's link, and takes a snapshot from before that has none", () => {
    const emailOnly = { ...brochure, chatLink: false };
    expect(snapshotSchema.parse({ ...snapshot, packagesOffered: [emailOnly] }).packagesOffered).toEqual([emailOnly]);
    expect(snapshotSchema.parse({ ...snapshot, packagesOffered: [brochure] }).packagesOffered?.[0]).not.toHaveProperty("chatLink");
    expect(snapshotSchema.safeParse({ ...snapshot, packagesOffered: [{ ...brochure, chatLink: "yes" }] }).success).toBe(false);
  });

  it("refuses more than 10 packages for one receptionist, an id that isn't a UUID, and a name past 80 characters", () => {
    const eleven = Array.from({ length: 11 }, (_, index) => ({ ...brochure, id: `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}` }));
    expect(snapshotSchema.safeParse({ ...snapshot, packagesOffered: eleven }).success).toBe(false);
    expect(snapshotSchema.safeParse({ ...snapshot, receptionists: [{ ...receptionist, infoPackageIds: eleven.map((entry) => entry.id) }] }).success).toBe(false);
    expect(snapshotSchema.safeParse({ ...snapshot, infoPackages: [{ ...brochure, id: "brochure" }] }).success).toBe(false);
    expect(snapshotSchema.safeParse({ ...snapshot, infoPackages: [{ ...brochure, name: "x".repeat(81) }] }).success).toBe(false);
  });
});
