import { describe, expect, it } from "vitest";

import { emptySurveyDefinition, type SnapshotReceptionist, type SnapshotSurvey } from "@lobbystack/shared";

import {
  buildBusinessContextSnapshot,
  channelInstructions,
  knowledgeDigestOf,
  snapshotForReceptionist,
  MAX_AGENT_RULE_CONTENT_CHARS,
  MAX_AGENT_RULE_TITLE_CHARS,
  MAX_AGENT_RULES_PER_SNAPSHOT,
} from "./snapshot";

describe("buildBusinessContextSnapshot", () => {
  it("includes the knowledge digest, prioritized snippets, and contact channels", () => {
    const snapshot = buildBusinessContextSnapshot({
      businessId: "biz-1",
      version: "v1",
      generatedAt: "2026-03-08T12:00:00.000Z",
      displayName: "Maple Family Clinic",
      timezone: "America/Toronto",
      defaultLocale: "en",
      businessType: "clinic",
      greeting: "Hello",
      tone: "warm",
      bookingPolicy: "Only confirm after booking.",
      summary: "General clinic",
      knowledgeDigest: "Parking is behind the building.",
      hours: [{ dayOfWeek: 1, openMinutes: 540, closeMinutes: 1020 }],
      closures: [],
      services: [{ id: "svc-1", name: "Checkup", durationMinutes: 30 }],
      rules: [
        { id: "rule-2", title: "Second", content: "Ask for call volume.", order: 2000 },
        { id: "rule-1", title: "First", content: "Ask business type.", order: 1000 },
      ],
      snippets: [
        { id: "snippet-1", title: "Parking", content: "Rear lot", tags: [], priority: 2 },
        { id: "snippet-2", title: "Masks", content: "Optional", tags: [], priority: 10 },
      ],
      transferPolicy: { mode: "on_urgent", transferNumber: "+14165551234" },
      appointmentChangePolicy: { enabled: true, allowCancel: false, allowReschedule: true, verificationMode: "otp_required" },
      phoneNumber: "+14165550000",
      smsNumber: "+14165550000",
      chatInstructions: "Be concise in the chat widget.",
    });

    expect(snapshot.transferPolicy.mode).toBe("on_urgent");
    expect(snapshot.appointmentChangePolicy).toEqual({ enabled: true, allowCancel: false, allowReschedule: true, verificationMode: "otp_required" });
    expect(snapshot.knowledgeDigest).toBe("Parking is behind the building.");
    expect(snapshot.chatInstructions).toBe("Be concise in the chat widget.");
    expect(snapshot.knowledgeSnippets?.map((snippet) => snippet.id)).toEqual([
      "snippet-2",
      "snippet-1",
    ]);
    expect(snapshot.rules?.map((rule) => rule.id)).toEqual(["rule-1", "rule-2"]);
    expect(snapshot.contactChannels.phoneNumber).toBe("+14165550000");
    // Calls say they're with an AI and recorded unless the business turned it off.
    expect(snapshot.recordingNotice).toBe(true);
  });

  it("keeps a business's choice to have calls not say they're with an AI and recorded", () => {
    const snapshot = buildBusinessContextSnapshot({
      businessId: "biz-1",
      version: "v1",
      generatedAt: "2026-03-08T12:00:00.000Z",
      displayName: "Maple Family Clinic",
      timezone: "America/Toronto",
      defaultLocale: "en",
      businessType: "clinic",
      greeting: "Hello",
      recordingNotice: false,
      tone: "warm",
      bookingPolicy: "Only confirm after booking.",
      summary: "General clinic",
      hours: [],
      closures: [],
      services: [],
      rules: [],
      snippets: [],
      transferPolicy: { mode: "never" },
    });

    expect(snapshot.recordingNotice).toBe(false);
  });

  it("caps rule count and text stored in snapshots", () => {
    const snapshot = buildBusinessContextSnapshot({
      businessId: "biz-1",
      version: "v1",
      generatedAt: "2026-03-08T12:00:00.000Z",
      displayName: "Maple Family Clinic",
      timezone: "America/Toronto",
      defaultLocale: "en",
      businessType: "clinic",
      greeting: "Hello",
      tone: "warm",
      bookingPolicy: "Only confirm after booking.",
      summary: "General clinic",
      hours: [],
      closures: [],
      services: [],
      rules: Array.from({ length: MAX_AGENT_RULES_PER_SNAPSHOT + 1 }, (_, index) => ({
        id: `rule-${index}`,
        title: `${index} ${"T".repeat(MAX_AGENT_RULE_TITLE_CHARS + 20)}`,
        content: `${index} ${"C".repeat(MAX_AGENT_RULE_CONTENT_CHARS + 20)}`,
        order: index,
      })),
      snippets: [],
      transferPolicy: { mode: "never" },
    });

    expect(snapshot.rules).toHaveLength(MAX_AGENT_RULES_PER_SNAPSHOT);
    expect(snapshot.rules?.at(-1)?.id).toBe(`rule-${MAX_AGENT_RULES_PER_SNAPSHOT - 1}`);
    expect(snapshot.rules?.every((rule) => rule.title.length <= MAX_AGENT_RULE_TITLE_CHARS)).toBe(
      true,
    );
    expect(
      snapshot.rules?.every((rule) => rule.content.length <= MAX_AGENT_RULE_CONTENT_CHARS),
    ).toBe(true);
  });
});

describe("snapshotForReceptionist", () => {
  const ids = { front: "00000000-0000-4000-8000-0000000000f1", gastown: "00000000-0000-4000-8000-0000000000f2", kitsilano: "00000000-0000-4000-8000-0000000000f3", catering: "00000000-0000-4000-8000-0000000000f4" };
  const base = { displayName: "Kitsilano Coffee", timezone: "America/Vancouver", tone: "warm" };
  function receptionist(id: string, values: Partial<SnapshotReceptionist>): SnapshotReceptionist {
    return {
      id, name: "Receptionist", description: "", isDefault: false, status: "active", listed: true, order: 1, knowledgeScope: "audience",
      greeting: "Hello", ...channelInstructions(base), bookingPolicy: "Confirm availability before booking.", bookingMode: "instant", transferPolicy: { mode: "on_request" }, snippetIds: [],
      ...values,
    };
  }
  const front = receptionist(ids.front, { name: "Front desk", isDefault: true, order: 0, knowledgeScope: "all", greeting: "Thanks for calling Kitsilano Coffee.", snippetIds: ["hours", "gastown-parking", "kits-patio"] });
  const gastown = receptionist(ids.gastown, { name: "Gastown store", description: "Orders and pickup at Gastown", pageUrl: "https://demo.example/profile/kitsilano-coffee/gastown", locale: "fr", greeting: "Bonjour, Gastown!", ...channelInstructions({ ...base, chatInstructions: "Answer as the Gastown store." }), bookingPolicy: "Gastown books pickups only.", bookingMode: "request", transferPolicy: { mode: "never" }, snippetIds: ["hours", "gastown-parking", "gastown-hours"] });
  const kitsilano = receptionist(ids.kitsilano, { name: "Kitsilano store", status: "paused", order: 2 });
  const catering = receptionist(ids.catering, { name: "Catering", listed: false, order: 3, snippetIds: ["hours"] });
  const documents = [
    { title: "Menu", sourceUrl: "https://kitsilanocoffee.ca/menu", tags: [], revision: 3 },
    { title: "Gastown store", sourceUrl: "https://kitsilanocoffee.ca/stores/gastown", tags: [], revision: 1, audience: "chosen" as const, receptionistIds: [ids.gastown] },
    { title: "Kitsilano store", sourceUrl: "https://kitsilanocoffee.ca/stores/kitsilano", tags: [], revision: 1, audience: "chosen" as const, receptionistIds: [ids.kitsilano] },
    { title: "Old store", sourceUrl: "https://kitsilanocoffee.ca/stores/old", tags: [], revision: 1, audience: "chosen" as const, receptionistIds: [] },
  ];
  function stored(receptionists = [front, gastown, kitsilano, catering], extra: Partial<Parameters<typeof buildBusinessContextSnapshot>[0]> = {}) {
    return buildBusinessContextSnapshot({
      businessId: "00000000-0000-4000-8000-0000000000b1", version: "v1", generatedAt: "2026-11-03T12:00:00.000Z", ...base, defaultLocale: "en", businessType: "other",
      greeting: front.greeting, bookingPolicy: front.bookingPolicy, summary: "Coffee and pastries in Vancouver.",
      hours: [], closures: [], services: [], transferPolicy: front.transferPolicy, bookingMode: "instant", recordingNotice: false,
      snippets: [
        { id: "hours", title: "Hours", content: "Every day 7 to 7.", tags: [], priority: 5 },
        { id: "gastown-parking", title: "Gastown parking", content: "Behind the store.", tags: [], priority: 3 },
        { id: "kits-patio", title: "Kitsilano patio", content: "Open in summer.", tags: [], priority: 1 },
      ],
      extraSnippets: [{ id: "gastown-hours", title: "Gastown hours", content: "Gastown closes at 5.", tags: [], priority: 0 }],
      knowledgeDigest: knowledgeDigestOf(documents),
      knowledgeDocuments: documents,
      receptionists,
      publicPageUrl: "https://demo.example/profile/kitsilano-coffee",
      ...extra,
    });
  }

  it("cuts the default receptionist's view from the stored fields, naming the other listed receptionists that answer", () => {
    const view = snapshotForReceptionist(stored(), null);
    expect(view).toMatchObject({ greeting: "Thanks for calling Kitsilano Coffee.", bookingMode: "instant", defaultLocale: "en", summary: "Coffee and pastries in Vancouver.", recordingNotice: false, publicPageUrl: "https://demo.example/profile/kitsilano-coffee" });
    expect(view.receptionist).toEqual({ id: ids.front, name: "Front desk", description: "", isDefault: true });
    expect(view.knowledgeSnippets?.map((entry) => entry.id)).toEqual(["hours", "gastown-parking", "kits-patio"]);
    // A paused receptionist doesn't answer, and an unlisted one isn't named.
    expect(view.otherReceptionists).toEqual([{ name: "Gastown store", description: "Orders and pickup at Gastown", pageUrl: "https://demo.example/profile/kitsilano-coffee/gastown" }]);
    expect(view.knowledgeDigest.split("\n").map((line) => JSON.parse(line).title)).toEqual(["Menu", "Gastown store", "Kitsilano store", "Old store"]);
    expect(view).not.toHaveProperty("moreReceptionists");
  });

  it("leaves nothing about other receptionists in a view: their settings, entries and the documents' audiences stay in the stored snapshot", () => {
    const view = snapshotForReceptionist(stored(), ids.gastown);
    expect(view).not.toHaveProperty("receptionists");
    expect(view).not.toHaveProperty("extraKnowledgeSnippets");
    expect(view).not.toHaveProperty("knowledgeDocuments");
    expect(JSON.stringify(view)).not.toContain(ids.kitsilano);
    expect(JSON.stringify(view)).not.toContain("Kitsilano patio");
  });

  it("gives another receptionist its own settings and language, its entries and only the documents it may use", () => {
    const view = snapshotForReceptionist(stored(), ids.gastown);
    expect(view).toMatchObject({ greeting: "Bonjour, Gastown!", chatInstructions: "Answer as the Gastown store.", bookingPolicy: "Gastown books pickups only.", bookingMode: "request", transferPolicy: { mode: "never" }, defaultLocale: "fr" });
    // The settings every receptionist shares come with it.
    expect(view).toMatchObject({ summary: "Coffee and pastries in Vancouver.", recordingNotice: false, timezone: "America/Vancouver" });
    expect(view.receptionist).toEqual({ id: ids.gastown, name: "Gastown store", description: "Orders and pickup at Gastown", isDefault: false });
    expect(view.knowledgeSnippets?.map((entry) => entry.id)).toEqual(["hours", "gastown-parking", "gastown-hours"]);
    expect(view.knowledgeDigest.split("\n").map((line) => JSON.parse(line).title)).toEqual(["Menu", "Gastown store"]);
    expect(view.otherReceptionists).toEqual([{ name: "Front desk", description: "" }]);
  });

  it("answers as the default receptionist for a paused, unknown or missing one", () => {
    const snapshot = stored();
    const frontView = snapshotForReceptionist(snapshot);
    for (const id of [ids.kitsilano, "00000000-0000-4000-8000-00000000dead", undefined, null]) {
      expect(snapshotForReceptionist(snapshot, id)).toEqual(frontView);
    }
  });

  it("leaves documents chosen only for archived receptionists to a default receptionist limited to its audience", () => {
    const view = snapshotForReceptionist(stored([{ ...front, knowledgeScope: "audience" }, gastown]), ids.front);
    expect(view.knowledgeDigest.split("\n").map((line) => JSON.parse(line).title)).toEqual(["Menu", "Old store"]);
  });

  it("names at most 12 other listed receptionists, in order, and counts the rest", () => {
    const stores = Array.from({ length: 14 }, (_, index) => receptionist(`00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`, { name: `Store ${index + 1}`, order: index + 1 }));
    const view = snapshotForReceptionist(stored([front, ...stores]), stores[0]!.id);
    expect(view.otherReceptionists?.map((entry) => entry.name)).toEqual(["Front desk", ...stores.slice(1, 12).map((entry) => entry.name)]);
    expect(view.moreReceptionists).toBe(2);
  });

  it("returns a snapshot from before receptionists as the default's view it already is", () => {
    const old = buildBusinessContextSnapshot({
      businessId: "00000000-0000-4000-8000-0000000000b1", version: "v0", generatedAt: "2026-10-01T12:00:00.000Z", ...base, defaultLocale: "en", businessType: "other",
      greeting: "Hi", bookingPolicy: "Book.", summary: "", hours: [], closures: [], services: [], transferPolicy: { mode: "never" },
      snippets: [{ id: "hours", title: "Hours", content: "7 to 7", tags: [], priority: 1 }],
    });
    expect(snapshotForReceptionist(old, ids.gastown)).toEqual(old);
  });

  describe("with locations", () => {
    const businessAddress = { line1: "1 Head Office Way", line2: null, city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" };
    const gastownPlace = { address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" }, summary: "Pickup at the side door." };
    const located = (receptionists: SnapshotReceptionist[], withBusinessAddress = true) => stored(receptionists, withBusinessAddress ? { businessAddress } : {});

    it("gives a receptionist its own location, with its summary", () => {
      const view = snapshotForReceptionist(located([front, { ...gastown, location: gastownPlace }]), ids.gastown);
      expect(view.location).toEqual(gastownPlace);
      expect(view).not.toHaveProperty("businessAddress");
    });

    it("gives one without a location the business page's address, marked as the business's, never a summary", () => {
      const view = snapshotForReceptionist(located([front, { ...gastown, location: gastownPlace }]), ids.front);
      expect(view.location).toEqual({ address: businessAddress, fromBusiness: true });
      // Nor another receptionist's summary.
      expect(JSON.stringify(view)).not.toContain("side door");
    });

    it("gives no location without one of its own or a published business page", () => {
      expect(snapshotForReceptionist(located([front, gastown], false), ids.gastown)).not.toHaveProperty("location");
    });

    it("gives a paused receptionist's entry points the default's location, not the paused one's", () => {
      const view = snapshotForReceptionist(located([{ ...front, location: { address: businessAddress, summary: "Head office." } }, { ...kitsilano, location: gastownPlace }]), ids.kitsilano);
      expect(view.location).toEqual({ address: businessAddress, summary: "Head office." });
    });

    it("says where the other receptionists are when they have a location of their own", () => {
      const cityOnly = { address: { line1: null, line2: null, city: "Burnaby", region: "BC", postalCode: null, countryCode: "CA" } };
      const view = snapshotForReceptionist(located([front, { ...gastown, location: gastownPlace }, { ...catering, listed: true, location: cityOnly }]), ids.front);
      expect(view.otherReceptionists?.map((entry) => entry.place ?? null)).toEqual(["Unit 1504, 100 Sample Street, Vancouver", "Burnaby"]);
      // The business page's address isn't a place of their own.
      expect(snapshotForReceptionist(located([front, gastown]), ids.front).otherReceptionists?.[0]).not.toHaveProperty("place");
    });

    it("keeps the location of a view that is cut again, and gives a snapshot from before receptionists the business page's address", () => {
      const view = snapshotForReceptionist(located([front, { ...gastown, location: gastownPlace }]), ids.gastown);
      expect(snapshotForReceptionist(view, ids.gastown).location).toEqual(gastownPlace);
      const old = buildBusinessContextSnapshot({
        businessId: "00000000-0000-4000-8000-0000000000b1", version: "v0", generatedAt: "2026-10-01T12:00:00.000Z", ...base, defaultLocale: "en", businessType: "other",
        greeting: "Hi", bookingPolicy: "Book.", summary: "", hours: [], closures: [], services: [], transferPolicy: { mode: "never" }, snippets: [], businessAddress,
      });
      expect(snapshotForReceptionist(old).location).toEqual({ address: businessAddress, fromBusiness: true });
    });
  });

  describe("with opening hours of its own", () => {
    const businessHours = [{ dayOfWeek: 1, openMinutes: 540, closeMinutes: 1020 }];
    const storeHours = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];
    const withHours = (receptionists: SnapshotReceptionist[]) => stored(receptionists, { hours: businessHours });

    it("gives a receptionist with hours of its own those hours, and the others the business's", () => {
      const snapshot = withHours([front, { ...gastown, hours: storeHours }, catering]);
      expect(snapshotForReceptionist(snapshot, ids.gastown).hours).toEqual(storeHours);
      expect(snapshotForReceptionist(snapshot, ids.catering).hours).toEqual(businessHours);
      const frontView = snapshotForReceptionist(snapshot, ids.front);
      expect(frontView.hours).toEqual(businessHours);
      // Nobody else's hours reach a view.
      expect(JSON.stringify(frontView)).not.toContain("\"dayOfWeek\":6");
    });

    it("keeps the business's hours for the default receptionist and for a paused one's entry points", () => {
      // Hours a receptionist kept from before it became the default stay unused.
      const snapshot = withHours([{ ...front, hours: storeHours }, { ...kitsilano, hours: storeHours }]);
      expect(snapshotForReceptionist(snapshot, ids.front).hours).toEqual(businessHours);
      expect(snapshotForReceptionist(snapshot, ids.kitsilano).hours).toEqual(businessHours);
    });

    it("keeps a view's own hours when it is cut again", () => {
      const view = snapshotForReceptionist(withHours([front, { ...gastown, hours: storeHours }]), ids.gastown);
      expect(snapshotForReceptionist(view, ids.gastown).hours).toEqual(storeHours);
      expect(snapshotForReceptionist(view, ids.gastown).ownHours).toBe(true);
    });

    // Its prompts say its own hours win over the business's, which an FAQ or the summary may give.
    it("marks a view whose hours are its own, and no other", () => {
      const snapshot = withHours([front, { ...gastown, hours: storeHours }, catering]);
      expect(snapshotForReceptionist(snapshot, ids.gastown).ownHours).toBe(true);
      for (const id of [ids.front, ids.catering, null]) expect(snapshotForReceptionist(snapshot, id)).not.toHaveProperty("ownHours");
      // Hours the default kept from before it became the default stay unused, and unmarked.
      expect(snapshotForReceptionist(withHours([{ ...front, hours: storeHours }, gastown]), ids.front)).not.toHaveProperty("ownHours");
      // A stored snapshot never answers as its own: a mark on it reaches no view of another receptionist.
      expect(snapshotForReceptionist({ ...snapshot, ownHours: true }, ids.catering)).not.toHaveProperty("ownHours");
    });
  });

  describe("where receptionists are listings", () => {
    const businessAddress = { line1: "1 Head Office Way", line2: null, city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" };
    const home = { address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" }, summary: "Asking $1,299,000. Two bedrooms." };
    const otherHome = { address: { line1: "22 Other Road", line2: null, city: "Burnaby", region: "BC", postalCode: "V5H 0A1", countryCode: "CA" } };
    const archived = { id: "00000000-0000-4000-8000-0000000000a1", name: "Sold listing", place: "5 Past Lane, Vancouver" };
    const listings = { listings: true };
    const titles = (view: { knowledgeDigest: string }) => view.knowledgeDigest.split("\n").filter(Boolean).map((line) => JSON.parse(line).title);

    it("marks the view as a listing's, gives it its own location and never the business page's address", () => {
      const snapshot = stored([front, { ...gastown, location: home }, catering], { businessAddress });
      const view = snapshotForReceptionist(snapshot, ids.gastown, listings);
      expect(view.listing).toBe(true);
      expect(view.location).toEqual(home);
      for (const id of [ids.front, ids.catering]) expect(snapshotForReceptionist(snapshot, id, listings)).not.toHaveProperty("location");
      // Other brands keep phase 1's fallback, and no mark.
      expect(snapshotForReceptionist(snapshot, ids.front, { listings: false }).location).toEqual({ address: businessAddress, fromBusiness: true });
      expect(snapshotForReceptionist(snapshot, ids.gastown, { listings: false })).not.toHaveProperty("listing");
    });

    it("tells the default listing which paused listing's entry point brought the person", () => {
      const view = snapshotForReceptionist(stored([front, { ...kitsilano, location: otherHome }]), ids.kitsilano, listings);
      expect(view.receptionist?.id).toBe(ids.front);
      expect(view.inactiveListing).toEqual({ name: "Kitsilano store", place: "22 Other Road, Burnaby" });
      // Without a location, its name alone.
      expect(snapshotForReceptionist(stored([front, kitsilano]), ids.kitsilano, listings).inactiveListing).toEqual({ name: "Kitsilano store" });
      // Other brands answer for it as before, without a word about it.
      expect(snapshotForReceptionist(stored([front, { ...kitsilano, location: otherHome }]), ids.kitsilano, { listings: false })).not.toHaveProperty("inactiveListing");
    });

    it("names an archived listing from the stored list, by its own id or the one a sign or number named", () => {
      const snapshot = stored([front, gastown, kitsilano], { archivedReceptionists: [archived] });
      expect(snapshotForReceptionist(snapshot, archived.id, listings).inactiveListing).toEqual({ name: "Sold listing", place: "5 Past Lane, Vancouver" });
      expect(snapshotForReceptionist(snapshot, ids.front, { ...listings, cameFromReceptionistId: archived.id }).inactiveListing).toEqual({ name: "Sold listing", place: "5 Past Lane, Vancouver" });
      expect(snapshotForReceptionist(snapshot, ids.front, { ...listings, cameFromReceptionistId: ids.kitsilano }).inactiveListing).toEqual({ name: "Kitsilano store" });
      // A listing that is active, the one answering, or one the snapshot doesn't know isn't named.
      for (const cameFromReceptionistId of [ids.gastown, ids.front, "00000000-0000-4000-8000-00000000dead", null]) {
        expect(snapshotForReceptionist(snapshot, ids.front, { ...listings, cameFromReceptionistId })).not.toHaveProperty("inactiveListing");
      }
      expect(snapshotForReceptionist(snapshot, "00000000-0000-4000-8000-00000000dead", listings)).not.toHaveProperty("inactiveListing");
      // The active listing a page names answers for itself.
      expect(snapshotForReceptionist(snapshot, ids.gastown, { ...listings, cameFromReceptionistId: archived.id })).not.toHaveProperty("inactiveListing");
      // The stored list stays out of every view.
      expect(snapshotForReceptionist(snapshot, ids.front, listings)).not.toHaveProperty("archivedReceptionists");
      expect(snapshotForReceptionist(snapshot, ids.front, { listings: false })).not.toHaveProperty("archivedReceptionists");
    });

    it("gives documents chosen only for archived listings to nobody, even the default listing", () => {
      const snapshot = stored([{ ...front, knowledgeScope: "audience" }, gastown]);
      expect(titles(snapshotForReceptionist(snapshot, ids.front, listings))).toEqual(["Menu"]);
      expect(titles(snapshotForReceptionist(snapshot, ids.front, { listings: false }))).toEqual(["Menu", "Old store"]);
    });

    it("keeps a cut view's marks when it is cut again, and gives a snapshot from before receptionists no borrowed address", () => {
      const view = snapshotForReceptionist(stored([front, { ...kitsilano, location: otherHome }], { businessAddress }), ids.kitsilano, listings);
      const again = snapshotForReceptionist(view, ids.kitsilano, listings);
      expect(again.listing).toBe(true);
      expect(again.inactiveListing).toEqual(view.inactiveListing);
      expect(again).not.toHaveProperty("location");
      const old = buildBusinessContextSnapshot({
        businessId: "00000000-0000-4000-8000-0000000000b1", version: "v0", generatedAt: "2026-10-01T12:00:00.000Z", ...base, defaultLocale: "en", businessType: "other",
        greeting: "Hi", bookingPolicy: "Book.", summary: "", hours: [], closures: [], services: [], transferPolicy: { mode: "never" }, snippets: [], businessAddress,
      });
      expect(snapshotForReceptionist(old, undefined, listings)).not.toHaveProperty("location");
    });

    it("stores the archived listings it is given, and none when there are none", () => {
      expect(stored([front], { archivedReceptionists: [archived] }).archivedReceptionists).toEqual([archived]);
      expect(stored([front], { archivedReceptionists: [] })).not.toHaveProperty("archivedReceptionists");
    });
  });

  describe("with a survey running", () => {
    const visit: SnapshotSurvey = {
      id: "00000000-0000-4000-8000-0000000000c1", versionId: "00000000-0000-4000-8000-0000000000c2", version: 2,
      definition: { ...emptySurveyDefinition(), opening: "Thanks for visiting our Gastown store.", closing: "Thank you.", questions: [{ key: "visit", label: "Visit", ask: "How was your visit to Gastown?", type: "rating", required: true }] },
    };
    const pastry: SnapshotSurvey = {
      id: "00000000-0000-4000-8000-0000000000c3", versionId: "00000000-0000-4000-8000-0000000000c4", version: 1,
      definition: { ...emptySurveyDefinition(), opening: "A question about our pastries.", closing: "Thanks.", questions: [{ key: "pastry", label: "Pastry", ask: "Which pastry should we bake next?", type: "text", required: false }] },
    };
    // The business turned the notice off for its own calls (stored() above).
    const surveyed = (receptionists: SnapshotReceptionist[], surveys = [visit, pastry]) => ({ ...stored(receptionists), surveys });

    it("gives a receptionist the survey its conversations run, and always says the notice", () => {
      const view = snapshotForReceptionist(surveyed([front, { ...gastown, surveyId: visit.id }, kitsilano, { ...catering, surveyId: pastry.id }]), ids.gastown);
      expect(view.survey).toEqual(visit);
      expect(view.recordingNotice).toBe(true);
      // The rest of the view is the receptionist's own, as without a survey.
      expect(view).toMatchObject({ greeting: "Bonjour, Gastown!", defaultLocale: "fr", receptionist: { id: ids.gastown } });
    });

    it("leaves nothing about another receptionist's survey in a view", () => {
      const snapshot = surveyed([front, { ...gastown, surveyId: visit.id }, kitsilano, { ...catering, surveyId: pastry.id }]);
      for (const id of [ids.gastown, ids.front]) {
        const view = snapshotForReceptionist(snapshot, id);
        expect(view).not.toHaveProperty("surveys");
        expect(JSON.stringify(view)).not.toContain("Which pastry should we bake next?");
        expect(JSON.stringify(view)).not.toContain(pastry.id);
      }
    });

    it("keeps the business's own calls as they were: the default receptionist runs no survey and keeps the business's choice about the notice", () => {
      const snapshot = surveyed([front, { ...gastown, surveyId: visit.id }, kitsilano, catering]);
      expect(snapshotForReceptionist(snapshot, null)).toEqual(snapshotForReceptionist(stored([front, { ...gastown, surveyId: visit.id }, kitsilano, catering]), null));
      expect(snapshotForReceptionist(snapshot, null)).toMatchObject({ recordingNotice: false });
      expect(snapshotForReceptionist(snapshot, null)).not.toHaveProperty("survey");
      // Even a default receptionist that names one, which the database doesn't allow, runs none.
      const wrong = snapshotForReceptionist(surveyed([{ ...front, surveyId: visit.id }, gastown]), ids.front);
      expect(wrong).not.toHaveProperty("survey");
      expect(wrong.recordingNotice).toBe(false);
    });

    it("runs no survey for a paused receptionist, whose conversations the default one answers", () => {
      const snapshot = surveyed([front, gastown, { ...kitsilano, surveyId: visit.id }, catering]);
      const view = snapshotForReceptionist(snapshot, ids.kitsilano);
      expect(view.receptionist).toMatchObject({ id: ids.front });
      expect(view).not.toHaveProperty("survey");
      expect(view.recordingNotice).toBe(false);
    });

    it("runs no survey for a receptionist that runs none, or whose survey the snapshot doesn't hold", () => {
      const snapshot = surveyed([front, { ...gastown, surveyId: visit.id }, kitsilano, catering], [pastry]);
      for (const id of [ids.gastown, ids.catering]) {
        const view = snapshotForReceptionist(snapshot, id);
        expect(view.receptionist).toMatchObject({ id });
        expect(view).not.toHaveProperty("survey");
        expect(view.recordingNotice).toBe(false);
      }
    });

    it("drops a survey a view was handed, so only the stored snapshot decides who runs one", () => {
      const view = snapshotForReceptionist({ ...surveyed([front, gastown, kitsilano, catering]), survey: visit }, ids.gastown);
      expect(view).not.toHaveProperty("survey");
    });
  });
});

describe("surveys in a stored snapshot", () => {
  const input = {
    businessId: "00000000-0000-4000-8000-0000000000b1", version: "v1", generatedAt: "2026-12-01T12:00:00.000Z", displayName: "Kitsilano Coffee", timezone: "America/Vancouver", tone: "warm",
    defaultLocale: "en" as const, businessType: "other" as const, greeting: "Hi", bookingPolicy: "Book.", summary: "", hours: [], closures: [], services: [], snippets: [], transferPolicy: { mode: "never" as const },
  };

  it("keeps each running survey as it was given", () => {
    const survey: SnapshotSurvey = { id: "00000000-0000-4000-8000-0000000000c1", versionId: "00000000-0000-4000-8000-0000000000c2", version: 4, definition: { ...emptySurveyDefinition(), purpose: "How the visit went" } };
    expect(buildBusinessContextSnapshot({ ...input, surveys: [survey] }).surveys).toEqual([survey]);
  });

  it("says nothing about surveys when none runs, so such a snapshot is what it was before surveys", () => {
    expect(buildBusinessContextSnapshot({ ...input, surveys: [] })).toEqual(buildBusinessContextSnapshot(input));
    expect(buildBusinessContextSnapshot({ ...input, surveys: [] })).not.toHaveProperty("surveys");
  });
});
