import { describe, expect, it } from "vitest";

import { formatPhoneForText, publicProfileAddress, senderIdentification } from "./senderIdentification";

const none = { address: null, phone: null, email: null, website: null };

describe("the line that says who an appointment text is from", () => {
  it("gives the mailing address and the business's phone number", () => {
    expect(senderIdentification({ ...none, address: "123 Main St, Vancouver, BC V6B 1A1", phone: "+16045550100", email: "hello@maple.example", website: "https://maple.example" }))
      .toBe("123 Main St, Vancouver, BC V6B 1A1, (604) 555-0100.");
  });

  it("falls back to the public email, then the website, without its https:// or a last slash", () => {
    expect(senderIdentification({ ...none, address: "123 Main St", email: "hello@maple.example", website: "https://maple.example/" })).toBe("123 Main St, hello@maple.example.");
    expect(senderIdentification({ ...none, address: "123 Main St", website: "https://www.maple.example/clinic/" })).toBe("123 Main St, www.maple.example/clinic.");
  });

  it("gives what there is, and nothing when there's nothing", () => {
    expect(senderIdentification({ ...none, address: "123 Main St" })).toBe("123 Main St.");
    expect(senderIdentification({ ...none, phone: "+16045550100" })).toBe("(604) 555-0100.");
    expect(senderIdentification(none)).toBeNull();
    expect(senderIdentification({ address: "  ", phone: "", email: " ", website: "" })).toBeNull();
  });

  it("puts an address typed on several lines on one, without a second full stop", () => {
    expect(senderIdentification({ ...none, address: " Unit 4,\n 123  Main St.\r\nVancouver BC. " })).toBe("Unit 4, 123 Main St., Vancouver BC.");
    expect(senderIdentification({ ...none, address: "123 Main St.", phone: "+16045550100" })).toBe("123 Main St., (604) 555-0100.");
  });

  it("writes curly quotes and long dashes the plain way", () => {
    expect(senderIdentification({ ...none, address: "12 rue de l’Église – Bureau 3" })).toBe("12 rue de l'Église - Bureau 3.");
  });

  it("keeps the letters GSM-7 has and drops the accents it hasn't, so the text stays in its cheaper encoding", () => {
    // é, è and É are GSM-7; ô, â, î, ç and ê would put the whole text in UCS-2.
    expect(senderIdentification({ ...none, address: "5 chemin de la Côte-des-Neiges, Montréal, QC H3H 1A1" })).toBe("5 chemin de la Cote-des-Neiges, Montréal, QC H3H 1A1.");
    expect(senderIdentification({ ...none, address: "Château Frontenac, L'Île-Perrot, Lévis, Rivière-du-Loup, Façade Été" })).toBe("Chateau Frontenac, L'Ile-Perrot, Lévis, Rivière-du-Loup, Facade Été.");
  });
});

describe("a phone number in a text", () => {
  it("is written the North American way for +1 numbers, and in the international way otherwise", () => {
    expect(formatPhoneForText("+16045550100")).toBe("(604) 555-0100");
    expect(formatPhoneForText("+442079460958")).toBe("+44 20 7946 0958");
    expect(formatPhoneForText("not a number")).toBe("not a number");
  });
});

describe("the public page's address", () => {
  it("joins its lines, then the city with the region and postal code", () => {
    expect(publicProfileAddress({ line1: "123 Main St", line2: "Suite 4", city: "Vancouver", region: "BC", postalCode: "V6B 1A1" })).toBe("123 Main St, Suite 4, Vancouver, BC V6B 1A1");
    expect(publicProfileAddress({ line1: "123 Main St", line2: null, city: null, region: null, postalCode: "V6B 1A1" })).toBe("123 Main St, V6B 1A1");
    expect(publicProfileAddress({ line1: null, line2: null, city: null, region: null, postalCode: null })).toBe("");
  });
});
