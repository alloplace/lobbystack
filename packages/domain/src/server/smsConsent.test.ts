import { afterEach, describe, expect, it, vi } from "vitest";

import { classifySmsConsentUpdate, classifySmsKeywordReply, isSmsKeyword, normalizeSmsKeyword, sharedSenderHelpReplyFrench, smsHelpReplyFrench, smsStopReply, smsStopReplyFrench } from "./sms";

describe("SMS consent classifiers", () => {
  it("normalizes keywords to alphanumeric uppercase", () => {
    expect(normalizeSmsKeyword("  stop! ")).toBe("STOP");
    expect(normalizeSmsKeyword("unsubscribe")).toBe("UNSUBSCRIBE");
  });

  it("classifies Twilio opt-out types with source precedence", () => {
    expect(classifySmsConsentUpdate({ body: "irrelevant", optOutType: "STOP" })).toEqual({ status: "opted_out", source: "twilio_opt_out:STOP" });
    expect(classifySmsConsentUpdate({ body: "irrelevant", optOutType: "START" })).toEqual({ status: "subscribed", source: "twilio_opt_out:START" });
  });

  it("classifies STOP and START keyword bodies", () => {
    expect(classifySmsConsentUpdate({ body: "stop" })).toEqual({ status: "opted_out", source: "keyword:STOP" });
    expect(classifySmsConsentUpdate({ body: "start" })).toEqual({ status: "subscribed", source: "keyword:START" });
    expect(classifySmsConsentUpdate({ body: "Yes please" })).toBeNull();
  });

  it("reads the FCC's seven opt-out words, with OPT OUT spelled any way", () => {
    for (const word of ["stop", "quit", "end", "revoke", "opt out", "Opt-Out", "OPTOUT", "cancel", "unsubscribe", "stopall"]) {
      expect(classifySmsConsentUpdate({ body: word })?.status, word).toBe("opted_out");
    }
    expect(classifySmsConsentUpdate({ body: "opt out" })).toEqual({ status: "opted_out", source: "keyword:OPTOUT" });
    expect(classifySmsConsentUpdate({ body: "Please revoke my booking" })).toBeNull();
  });

  it("folds accents, so ARRÊT, arrêt and ARRET all opt out in French", () => {
    expect(normalizeSmsKeyword(" Arrêt ! ")).toBe("ARRET");
    for (const word of ["ARRÊT", "arrêt", "ARRET", "Arret."]) expect(classifySmsConsentUpdate({ body: word }), word).toEqual({ status: "opted_out", source: "keyword:ARRET" });
    expect(classifySmsConsentUpdate({ body: "Arrêt de bus?" })).toBeNull();
  });

  it("answers AIDE with the help reply in French, and confirms ARRÊT in French, which Twilio doesn't", () => {
    expect(classifySmsKeywordReply({ body: "aide" }, "AlloPlace")).toMatchObject({ kind: "help", body: expect.stringContaining("Pour de l'aide") });
    expect(classifySmsKeywordReply({ body: "Arrêt" }, "AlloPlace")).toEqual({ kind: "stop", body: "AlloPlace : Vous ne recevrez plus de textos de ce numéro. Répondez START pour les recevoir de nouveau." });
    // Twilio confirms its own English words, so LobbyStack doesn't answer them.
    expect(classifySmsKeywordReply({ body: "revoke" }, "AlloPlace")).toBeNull();
    expect(classifySmsKeywordReply({ body: "OPTOUT" }, "AlloPlace")).toBeNull();
    expect(classifySmsKeywordReply({ body: "optout" }, "AlloPlace")).toBeNull();
  });

  it("confirms OPT OUT in two words, which Twilio doesn't take as its OPTOUT, once in English", () => {
    for (const body of ["opt out", "OPT OUT", "Opt-Out", "opt_out", " Opt  out. "]) {
      expect(classifySmsKeywordReply({ body }, "AlloPlace"), body).toEqual({ kind: "stop", body: "AlloPlace: You won't get any more texts from this number. Reply START to get them again." });
    }
    // When Twilio took it as its own opt-out, it confirmed it.
    expect(classifySmsKeywordReply({ body: "opt out", optOutType: "STOP" }, "AlloPlace")).toBeNull();
    expect(classifySmsKeywordReply({ body: "Opt out of what?" }, "AlloPlace")).toBeNull();
  });

  it("keeps every French reply in the GSM-7 alphabet, so it costs no more than the English", () => {
    const gsm7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
    for (const body of [smsHelpReplyFrench("AlloPlace"), smsStopReplyFrench("AlloPlace"), sharedSenderHelpReplyFrench("AlloPlace"), smsStopReply("AlloPlace")]) expect(body).toMatch(gsm7);
  });

  it("tells a text that is only a keyword from one that says more", () => {
    for (const word of ["STOP", "arrêt", "Aide", "help", "START", "opt-out"]) expect(isSmsKeyword(word), word).toBe(true);
    for (const text of ["Stop by at 5?", "Can you help me?", "Is the condo on Main still available?"]) expect(isSmsKeyword(text), text).toBe(false);
  });

  it("returns compliance replies only for HELP and START", () => {
    expect(classifySmsKeywordReply({ body: "help" }, "AlloPlace")?.kind).toBe("help");
    expect(classifySmsKeywordReply({ body: "start" }, "AlloPlace")?.kind).toBe("start");
    expect(classifySmsKeywordReply({ body: "stop" }, "AlloPlace")).toBeNull();
    expect(classifySmsKeywordReply({ body: "hello" }, "AlloPlace")).toBeNull();
  });
});

describe("SMS HELP replies", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keep LobbyStack's registered wording on a deployment that shows LobbyStack", async () => {
    // The brand is resolved once per process, so this test loads the modules afresh.
    vi.resetModules();
    vi.stubEnv("BRAND_PRESET", "lobbystack");
    const sms = await import("./sms");
    expect(sms.classifySmsKeywordReply({ body: "help" }, "LobbyStack")?.body).toBe("LobbyStack: For help, contact hello@lobbystack.com or visit https://lobbystack.com. Reply STOP to opt out.");
    expect(sms.sharedSenderHelpReply("LobbyStack")).toBe("LobbyStack: For help with an appointment, call the business you booked with. For anything else, email hello@lobbystack.com. Reply STOP to opt out.");
  });

  it("give the deployment's own name, and the address and website of the brand file its domain picks", async () => {
    // The brand is resolved once per process, so this test loads the modules afresh.
    vi.resetModules();
    vi.stubEnv("APP_BASE_URL", "https://demo.alloplace.com");
    const sms = await import("./sms");
    expect(sms.classifySmsKeywordReply({ body: "HELP" }, "AlloPlace")?.body).toBe("AlloPlace: For help, contact support@alloplace.com or visit https://alloplace.com. Reply STOP to opt out.");
    expect(sms.classifySmsKeywordReply({ body: "START" }, "AlloPlace")?.body).toBe("AlloPlace: You are subscribed again. Reply HELP for help or STOP to opt out.");
    expect(sms.sharedSenderHelpReply("AlloPlace")).toBe("AlloPlace: For help with an appointment, call the business you booked with. For anything else, email support@alloplace.com. Reply STOP to opt out.");
    expect(sms.sharedSenderStartReply("AlloPlace")).toBe("AlloPlace: You can get texts from this number again. Reply HELP for help or STOP to opt out.");
  });
});
