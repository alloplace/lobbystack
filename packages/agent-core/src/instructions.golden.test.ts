import { snapshotForReceptionist } from "@lobbystack/domain";
import { demoSnapshot, type BusinessContextSnapshot, type SnapshotReceptionist } from "@lobbystack/shared";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildAgentInstructions, buildLiveInstructions } from "./instructions";

// The prompts, byte for byte, for five receptionists: one alone without a
// location, one with its own location among fourteen others, the same one as
// a listing, that listing with its typed details, and a store with opening
// hours of its own, for chats, texts, the call backend and GPT-Live on a phone
// and in a browser. A change to any prompt builder shows here as a diff of the
// files in __golden__, so a change meant for one kind of receptionist can't
// reach another's prompt unseen. Run vitest with -u to accept a change, then
// read the diff.

const callStart = DateTime.fromISO("2026-10-01T18:30:00.000Z");
const callerPhone = "+14165550134";

const receptionist = (id: string, name: string, overrides: Partial<SnapshotReceptionist> = {}): SnapshotReceptionist => ({
  id, name, description: "", isDefault: false, status: "active", listed: true, order: 1, knowledgeScope: "all",
  greeting: `Hello, this is ${name}.`, voiceInstructions: "", smsInstructions: "", chatInstructions: "", bookingPolicy: "", bookingMode: "instant", transferPolicy: { mode: "never" }, snippetIds: [],
  ...overrides,
});

const frontDeskId = "00000000-0000-4000-8000-0000000000b1";
const harbourId = "00000000-0000-4000-8000-0000000000b2";
const others = Array.from({ length: 13 }, (_, index) => receptionist(`00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`, `Desk ${index + 1}`, {
  order: index + 2,
  description: `Questions about wing ${index + 1}.`,
  ...(index % 2 ? { location: { address: { line1: `${index + 20} Other Road`, line2: null, city: "Vancouver", region: "BC", postalCode: "V6B 1A1", countryCode: "CA" } } } : {}),
}));
const stored: BusinessContextSnapshot = {
  ...demoSnapshot,
  businessAddress: { line1: "1 Head Office Way", line2: null, city: "Toronto", region: "ON", postalCode: "M5V 2T6", countryCode: "CA" },
  receptionists: [
    receptionist(frontDeskId, "Front desk", { isDefault: true, order: 0, description: "Appointments and general questions." }),
    receptionist(harbourId, "Harbour desk", {
      description: "The harbour office.",
      location: {
        address: { line1: "100 Sample Street", line2: "Unit 1504", city: "Vancouver", region: "BC", postalCode: "V6C 0A1", countryCode: "CA" },
        summary: "On the 15th floor, by the north elevators. Parking under the building.",
      },
    }),
    ...others,
  ],
};

// The listing again, with its typed details and a sale that closed.
const detailed: BusinessContextSnapshot = {
  ...stored,
  receptionists: stored.receptionists!.map((entry) => entry.id === harbourId && entry.location
    ? { ...entry, location: { ...entry.location, listing: { listPrice: 1_250_000, listPriceCurrency: "CAD", standardStatus: "closed", bedroomsTotal: 2, bathroomsTotalInteger: 2, livingArea: 812.5, livingAreaUnits: "square_feet", yearBuilt: 2016, listingId: "R0000001" } } }
    : entry),
};

// A store with opening hours of its own, beside the business's hours in the
// managed starter FAQ every business gets.
const storeId = "00000000-0000-4000-8000-0000000000b3";
const withOwnHours: BusinessContextSnapshot = {
  ...demoSnapshot,
  knowledgeSnippets: [{ id: "starter-hours", title: "When is Maple Family Clinic open?", content: "Maple Family Clinic's hours are: Monday to Thursday 9 AM to 5 PM, Friday 9 AM to 4 PM. Outside those hours the receptionist still answers and takes a message for the team.", tags: [], priority: 50 }],
  receptionists: [
    receptionist(frontDeskId, "Front desk", { isDefault: true, order: 0, snippetIds: ["starter-hours"] }),
    receptionist(storeId, "Store", { snippetIds: ["starter-hours"], hours: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 600, closeMinutes: 1080 })).concat({ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }) }),
  ],
};

const views: Record<string, BusinessContextSnapshot> = {
  alone: demoSnapshot,
  located: snapshotForReceptionist(stored, harbourId, { listings: false }),
  // The default, without a location of its own, gives the business page's address as the business's.
  borrowed: snapshotForReceptionist(stored, frontDeskId, { listings: false }),
  listing: snapshotForReceptionist(stored, harbourId, { listings: true }),
  detailed: snapshotForReceptionist(detailed, harbourId, { listings: true }),
  hours: snapshotForReceptionist(withOwnHours, storeId, { listings: false }),
};

describe("prompts, byte for byte", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(callStart.toJSDate());
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  for (const [name, view] of Object.entries(views)) {
    it(`keeps the ${name} receptionist's chat prompt`, async () => {
      await expect(buildAgentInstructions(view, "web_chat")).toMatchFileSnapshot(`__golden__/${name}.chat.txt`);
    });

    it(`keeps the ${name} receptionist's text prompt`, async () => {
      // A new texter, whose answer about texts about appointments the reply job reads as not asked.
      await expect(buildAgentInstructions(view, "sms", { callerPhone, firstReply: true, textConsent: "not_asked" })).toMatchFileSnapshot(`__golden__/${name}.text.txt`);
    });

    it(`keeps the ${name} receptionist's call backend prompt`, async () => {
      await expect(buildAgentInstructions(view, "voice", { callerPhone, endsCalls: true })).toMatchFileSnapshot(`__golden__/${name}.backend.txt`);
    });

    it(`keeps the ${name} receptionist's GPT-Live prompt`, async () => {
      await expect(buildLiveInstructions(view, callStart, "voice")).toMatchFileSnapshot(`__golden__/${name}.live.txt`);
    });

    it(`keeps the ${name} receptionist's GPT-Live prompt for a browser call`, async () => {
      await expect(buildLiveInstructions(view, callStart, "web_voice")).toMatchFileSnapshot(`__golden__/${name}.web.txt`);
    });
  }
});
