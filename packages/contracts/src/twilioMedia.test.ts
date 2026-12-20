import { describe, expect, it } from "vitest";

import { twilioInboundMedia } from "./index";

// The pictures and files a text came with, as Twilio's webhook names them
// (docs/features/sms.md#see-the-pictures-people-text): only Twilio's own
// address for a media file of this text is kept, by its SID, with its type.

const hex = (seed: string) => seed.repeat(32).slice(0, 32);
const ACCOUNT = `AC${hex("a1")}`;
const MESSAGE = `MM${hex("b2")}`;
const media = (seed: string) => `ME${hex(seed)}`;
const url = (sid: string, message = MESSAGE, host = "api.twilio.com") => `https://${host}/2010-04-01/Accounts/${ACCOUNT}/Messages/${message}/Media/${sid}`;

describe("twilioInboundMedia", () => {
  it("keeps each media file of the text in Twilio's order, by its SID, with its type in lower case", () => {
    expect(twilioInboundMedia({ MessageSid: MESSAGE, NumMedia: "2", MediaUrl0: url(media("c3")), MediaContentType0: "image/JPEG", MediaUrl1: url(media("d4")), MediaContentType1: "video/mp4" })).toEqual([
      { sid: media("c3"), contentType: "image/jpeg" },
      { sid: media("d4"), contentType: "video/mp4" },
    ]);
  });

  it("reads the SID from SmsSid when Twilio sends no MessageSid", () => {
    expect(twilioInboundMedia({ SmsSid: MESSAGE, NumMedia: "1", MediaUrl0: url(media("c3")), MediaContentType0: "image/png" })).toEqual([{ sid: media("c3"), contentType: "image/png" }]);
  });

  it("has nothing when the text has no media, or NumMedia isn't a count", () => {
    for (const NumMedia of [undefined, "0", "", "two", "-1"]) {
      expect(twilioInboundMedia({ MessageSid: MESSAGE, ...(NumMedia === undefined ? {} : { NumMedia }), MediaUrl0: url(media("c3")), MediaContentType0: "image/png" })).toEqual([]);
    }
  });

  it("leaves out an address that isn't Twilio's for a media file of this text", () => {
    const refused = [
      `http://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/Messages/${MESSAGE}/Media/${media("c3")}`,
      url(media("c3"), MESSAGE, "api.twilio.com.example.com"),
      url(media("c3"), MESSAGE, "evil.example.com"),
      `${url(media("c3"))}/extra`,
      `${url(media("c3"))}?x=1`,
      url(`ME${hex("c3").toUpperCase()}`),
      url(media("c3"), `MM${hex("ee")}`),
      url(`MX${hex("c3")}`),
      "",
    ];
    for (const MediaUrl0 of refused) {
      expect(twilioInboundMedia({ MessageSid: MESSAGE, NumMedia: "2", MediaUrl0, MediaContentType0: "image/png", MediaUrl1: url(media("d4")), MediaContentType1: "image/gif" }), MediaUrl0).toEqual([{ sid: media("d4"), contentType: "image/gif" }]);
    }
  });

  it("calls a missing or odd type a plain file, and drops the type's parameters", () => {
    expect(twilioInboundMedia({ MessageSid: MESSAGE, NumMedia: "4", MediaUrl0: url(media("c3")), MediaUrl1: url(media("d4")), MediaContentType1: "text/html<script>", MediaUrl2: url(media("e5")), MediaContentType2: "image/jpeg; charset=binary", MediaUrl3: url(media("f6")), MediaContentType3: "picture" })).toEqual([
      { sid: media("c3"), contentType: "application/octet-stream" },
      { sid: media("d4"), contentType: "application/octet-stream" },
      { sid: media("e5"), contentType: "image/jpeg" },
      { sid: media("f6"), contentType: "application/octet-stream" },
    ]);
  });

  it("keeps at most 10, as many as Twilio allows on a text", () => {
    const params: Record<string, string> = { MessageSid: MESSAGE, NumMedia: "12" };
    for (let index = 0; index < 12; index++) {
      params[`MediaUrl${index}`] = url(media(index.toString(16).padStart(2, "0")));
      params[`MediaContentType${index}`] = "image/png";
    }
    const kept = twilioInboundMedia(params);
    expect(kept).toHaveLength(10);
    expect(kept.at(-1)).toEqual({ sid: media("09"), contentType: "image/png" });
  });
});
