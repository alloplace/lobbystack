import { intlLocale, type InfoPackageItemKind, type InterfaceLocale } from "@lobbystack/shared";

import { renderHtml, renderText, type Block, type EmailContent } from "./templates";

// The email that carries an info package (docs/features/info-packages.md#the-email).
// The subject and the paragraphs are the business's own words, already filled
// and plain; everything around them is fixed, in the recipient's language: the
// button to the download page, what the package holds, until when the link
// works, why the email came, who sent it and from where, and how to get no
// more. Nothing a stranger said reaches it but a first name of letters, which
// the business's text placed.

export type InfoPackageEmailInput = {
  locale: InterfaceLocale;
  /** The business's sender name, which heads the email and names who sent it. */
  senderName: string;
  packageName: string;
  /** The business's subject and text with their variables filled. */
  subject: string;
  body: string;
  downloadUrl: string;
  unsubscribeUrl: string;
  linkExpiresAt: Date;
  /** The business's time zone, for the dates. */
  timeZone: string;
  items: Array<{ name: string; kind: InfoPackageItemKind }>;
  /** Where the package was asked for, and when. */
  channel: "call" | "chat" | "text" | "dashboard";
  test: boolean;
  requestedAt: Date;
  mailingAddress: string;
  contactLine: string;
  privacyUrl: string | null;
  /** The files ride along as attachments too. */
  attached: boolean;
};

type Copy = {
  button: string;
  kinds: Record<InfoPackageItemKind, string>;
  expires: (date: string) => string;
  attached: string;
  testEyebrow: string;
  testNote: (packageName: string) => string;
  testSubject: string;
  reason: { call: (sender: string, packageName: string, date: string) => string; chat: (sender: string, packageName: string, date: string) => string; text: (sender: string, packageName: string, date: string) => string; team: (sender: string, packageName: string) => string; test: (sender: string, date: string) => string };
  unsubscribeLead: (sender: string) => string;
  unsubscribe: string;
  privacyLead: string;
  privacy: (sender: string) => string;
};

// French and Spanish name the package without a pronoun that would agree with
// its gender, and Serbian keeps the sender out of a verb that would.
const COPY: Record<InterfaceLocale, Copy> = {
  en: {
    button: "Open the documents",
    kinds: { pdf: "PDF", word: "Word document", image: "Image", file: "File", link: "Link" },
    expires: (date) => `The link works until ${date}.`,
    attached: "The files are attached to this email as well.",
    testEyebrow: "Test email",
    testNote: (name) => `This is a test of ${name}. People who ask for it get the same email, without this line.`,
    testSubject: "[Test]",
    reason: {
      call: (sender, name, date) => `${sender} sent you ${name} because you asked for it on a call on ${date}.`,
      chat: (sender, name, date) => `${sender} sent you ${name} because you asked for it in a chat on their website on ${date}.`,
      text: (sender, name, date) => `${sender} sent you ${name} because you asked for it in a text message on ${date}.`,
      team: (sender, name) => `${sender} sent you ${name} at your request.`,
      test: (sender, date) => `This test was sent from ${sender}'s dashboard on ${date}.`,
    },
    unsubscribeLead: (sender) => `To get no more of these emails from ${sender},`,
    unsubscribe: "unsubscribe",
    privacyLead: "Read",
    privacy: (sender) => `${sender}'s privacy policy`,
  },
  fr: {
    button: "Ouvrir les documents",
    kinds: { pdf: "PDF", word: "Document Word", image: "Image", file: "Fichier", link: "Lien" },
    expires: (date) => `Le lien fonctionne jusqu'au ${date}.`,
    attached: "Les fichiers sont aussi joints à ce courriel.",
    testEyebrow: "Courriel de test",
    testNote: (name) => `Ceci est un test de ${name}. Les personnes qui en font la demande reçoivent le même courriel, sans cette ligne.`,
    testSubject: "[Test]",
    reason: {
      call: (sender, name, date) => `${sender} vous a envoyé ${name} à la suite de votre demande lors d'un appel le ${date}.`,
      chat: (sender, name, date) => `${sender} vous a envoyé ${name} à la suite de votre demande dans une discussion sur son site web le ${date}.`,
      text: (sender, name, date) => `${sender} vous a envoyé ${name} à la suite de votre demande par texto le ${date}.`,
      team: (sender, name) => `${sender} vous envoie ${name} à votre demande.`,
      test: (sender, date) => `Ce test a été envoyé depuis le tableau de bord de ${sender} le ${date}.`,
    },
    unsubscribeLead: (sender) => `Pour ne plus recevoir ces courriels de ${sender},`,
    unsubscribe: "désabonnez-vous",
    privacyLead: "Lisez la",
    privacy: (sender) => `politique de confidentialité de ${sender}`,
  },
  es: {
    button: "Abrir los documentos",
    kinds: { pdf: "PDF", word: "Documento de Word", image: "Imagen", file: "Archivo", link: "Enlace" },
    expires: (date) => `El enlace funciona hasta el ${date}.`,
    attached: "Los archivos también van adjuntos a este correo.",
    testEyebrow: "Correo de prueba",
    testNote: (name) => `Esta es una prueba de ${name}. Quienes lo solicitan reciben el mismo correo, sin esta línea.`,
    testSubject: "[Prueba]",
    reason: {
      call: (sender, name, date) => `${sender} le envió ${name} en respuesta a su solicitud en una llamada el ${date}.`,
      chat: (sender, name, date) => `${sender} le envió ${name} en respuesta a su solicitud en un chat de su sitio web el ${date}.`,
      text: (sender, name, date) => `${sender} le envió ${name} en respuesta a su solicitud por mensaje de texto el ${date}.`,
      team: (sender, name) => `${sender} le envió ${name} a solicitud suya.`,
      test: (sender, date) => `Esta prueba se envió desde el panel de ${sender} el ${date}.`,
    },
    unsubscribeLead: (sender) => `Para no recibir más estos correos de ${sender},`,
    unsubscribe: "cancele la suscripción",
    privacyLead: "Lea la",
    privacy: (sender) => `política de privacidad de ${sender}`,
  },
  sr: {
    button: "Otvorite dokumente",
    kinds: { pdf: "PDF", word: "Word dokument", image: "Slika", file: "Datoteka", link: "Link" },
    expires: (date) => `Link radi do ${date}.`,
    attached: "Datoteke su priložene i uz ovaj imejl.",
    testEyebrow: "Probni imejl",
    testNote: (name) => `Ovo je probni imejl za ${name}. Ko zatraži ovaj paket, dobija isti imejl bez ovog reda.`,
    testSubject: "[Proba]",
    reason: {
      call: (_sender, name, date) => `Ovaj imejl ste dobili jer ste zatražili ${name} tokom poziva (${date}).`,
      chat: (_sender, name, date) => `Ovaj imejl ste dobili jer ste zatražili ${name} u četu na veb-sajtu (${date}).`,
      text: (_sender, name, date) => `Ovaj imejl ste dobili jer ste zatražili ${name} u SMS poruci (${date}).`,
      team: (_sender, name) => `Ovaj imejl ste dobili jer ste zatražili ${name}, pa vam ga je tim poslao.`,
      test: (_sender, date) => `Ovaj probni imejl je poslat sa kontrolne table (${date}).`,
    },
    unsubscribeLead: () => "Ako više ne želite ove imejlove,",
    unsubscribe: "odjavite se",
    privacyLead: "Pročitajte",
    privacy: () => "politiku privatnosti",
  },
};

function formatDate(date: Date, locale: InterfaceLocale, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone: "UTC" }).format(date);
  }
}

/** The business's text as paragraphs: a blank line starts a new one, a single line break stays one. */
function paragraphs(body: string): Block[] {
  return body.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean).map((text) => ({ kind: "paragraph", text }));
}

/** The subject the recipient sees: the business's own, marked when it is a test. */
export function infoPackageEmailSubject(input: Pick<InfoPackageEmailInput, "locale" | "subject" | "test">): string {
  return input.test ? `${COPY[input.locale].testSubject} ${input.subject}` : input.subject;
}

/** The package email as plain text and HTML, with its subject. */
export function renderInfoPackageEmail(input: InfoPackageEmailInput): { subject: string; text: string; html: string } {
  const copy = COPY[input.locale];
  const requested = formatDate(input.requestedAt, input.locale, input.timeZone);
  const reason = input.test ? copy.reason.test(input.senderName, requested)
    : input.channel === "call" ? copy.reason.call(input.senderName, input.packageName, requested)
    : input.channel === "chat" ? copy.reason.chat(input.senderName, input.packageName, requested)
    : input.channel === "text" ? copy.reason.text(input.senderName, input.packageName, requested)
    : copy.reason.team(input.senderName, input.packageName);
  const sender = [input.senderName, input.mailingAddress].filter(Boolean).join(", ");
  const footer = [reason, `${sender}.`, input.contactLine.trim(), copy.unsubscribeLead(input.senderName)].filter(Boolean).join(" ");
  const blocks: Block[] = [
    ...(input.test ? [{ kind: "paragraph", text: copy.testNote(input.packageName) } satisfies Block] : []),
    ...paragraphs(input.body),
    { kind: "button", label: copy.button, url: input.downloadUrl },
    ...(input.items.length ? [{ kind: "facts", rows: input.items.map((item) => ({ label: item.name, value: copy.kinds[item.kind] })) } satisfies Block] : []),
    { kind: "paragraph", text: copy.expires(formatDate(input.linkExpiresAt, input.locale, input.timeZone)) },
    ...(input.attached ? [{ kind: "paragraph", text: copy.attached } satisfies Block] : []),
    ...(input.privacyUrl ? [{ kind: "paragraph", text: copy.privacyLead, link: { label: copy.privacy(input.senderName), url: input.privacyUrl } } satisfies Block] : []),
  ];
  const content: EmailContent = {
    locale: input.locale,
    ...(input.test ? { eyebrow: copy.testEyebrow } : {}),
    heading: input.packageName,
    blocks,
    reason: { text: footer, link: { label: copy.unsubscribe, url: input.unsubscribeUrl } },
  };
  const subject = infoPackageEmailSubject(input);
  // The business's name heads the email in place of the deployment's, and no brand logo shows: the email is the business's.
  return { subject, text: renderText(content), html: renderHtml(content, { appName: input.senderName, logo: undefined, title: subject }) };
}
