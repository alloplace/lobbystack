import { snapshotForReceptionist } from "@lobbystack/domain";
import { demoSnapshot, type BusinessContextSnapshot, type SnapshotReceptionist } from "@lobbystack/shared";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildAgentInstructions, buildLiveInstructions } from "./instructions";

// The prompts, byte for byte, for three receptionists: one alone without a
// location, one with its own location among fourteen others, and the same one
// as a listing. A change to any prompt builder shows here as a diff of the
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

const views: Record<string, BusinessContextSnapshot> = {
  alone: demoSnapshot,
  located: snapshotForReceptionist(stored, harbourId, { listings: false }),
  listing: snapshotForReceptionist(stored, harbourId, { listings: true }),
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

    it(`keeps the ${name} receptionist's call backend prompt`, async () => {
      await expect(buildAgentInstructions(view, "voice", { callerPhone, endsCalls: true })).toMatchFileSnapshot(`__golden__/${name}.backend.txt`);
    });

    it(`keeps the ${name} receptionist's GPT-Live prompt`, async () => {
      await expect(buildLiveInstructions(view, callStart, "voice")).toMatchFileSnapshot(`__golden__/${name}.live.txt`);
    });
  }
});
