# Drafting a new industry's starter knowledge

A first draft of a new industry's template comes from an AI model with the prompt below, then a person rewrites it. The draft is never the template: every line is read and checked against [the rules](../README.md#writing-the-text), every safety line is checked against a source the person reads themselves, and `pnpm starter:build` has the last word on the format.

## How to use it

1. Fill in the four values in angle brackets at the top of the prompt.
2. Give the model the prompt with an existing industry as the example of the format: `templates/plumbing/industry.yaml`, `templates/plumbing/en/starter.yaml`, one of its guides and `templates/plumbing/en/questions.yaml`.
3. Save what it writes under `templates/<key>/`, run `pnpm starter:build`, and fix what it lists.
4. Go through the "Safety lines to check" list it ends with. Find a public source for each line and read it: a utility, a fire service, a health agency or a regulator. Change the line to say what the source says, or delete it. Put each one in the industry's README with the page and the date you read it.
5. Read every line again as a caller would hear it, then have it reviewed as [the README](../README.md#adding-an-industry) says.

Don't give the model anything from a real business, such as a customer's website, price list or policies: the template is for every business of the kind.

## The prompt

```text
Industry: <industry name, such as "Appliance repair">
Key: <key, such as appliance_repair>
What these businesses do: <a sentence or two, such as "repair washers, dryers, fridges, stoves and dishwashers in customers' homes">
Region: Canada and the United States

You're writing the starter knowledge an AI receptionist gets when a small
business of this kind signs up. The receptionist answers the business's phone
calls and website chats at any hour, answers questions from its knowledge, and
takes messages for the team. The owner adds their own prices, hours, areas
and policies later. What you write is read aloud to callers for every business
of this kind, so it must be true for all of them.

Follow the format of the example industry exactly. Write these files:

1. industry.yaml: key, version 1, order 98 and icon "store" (the person
   sets both), group (property, home_services, auto or personal_services),
   names in English, French, Spanish and
   Serbian (Latin script), phrases in English and French ("a plumbing
   business"), and up to 40 search keywords in those languages.
2. en/starter.yaml: three guides, twelve FAQs, two rules and four services.
3. en/guides/01-<topic>.md, 02-<topic>.md, 03-<topic>.md: the three guides.
   The first covers the common jobs and how to book; the second, urgent
   problems and what to do while waiting; the third, prices, estimates or
   quotes, and payment.
4. en/questions.yaml: about twenty questions callers ask, in their own
   words, each with the guides (guides/<file>) or FAQs (faq:<key>) that
   answer it. Every guide answers at least one.

How to write:

- Write about "the team" and "the receptionist". Never write "we" or "our".
- Never give or promise anything a business would have to confirm: no prices
  or price ranges, hours, areas served, arrival or response times, licences,
  insurance, bonds, certifications, guarantees, warranties, discounts, free
  estimates, years in business, awards or ratings. Where a caller asks about
  one of these, the receptionist takes the details and the team follows up.
- No names, numbers, addresses or policies of any real company or person.
- Short sentences that read well aloud, one idea each. No tables, no
  footnotes, no "see above".
- Say what details the receptionist asks for when it takes a message: name,
  number, address, what's wrong, how urgent.

Guides:

- Start with a "# " title, then one or two sentences on what the guide covers.
- Every "## " heading is one question as a caller would ask it, ending with
  a question mark. The section under it answers that question alone, and
  names its subject instead of saying "it" or "as above".
- Each section, heading included, is at most 1,500 characters.
- Each section ends with a line "Also asked as: " and eight to twelve other
  words or phrases callers use for the same subject.
- No "###" headings, and no placeholders such as {{business.name}}.

FAQs: the twelve questions callers ask most, each answered in two to four
sentences. Keys in lowercase with hyphens. Don't use the keys contact,
hours, location, about or danger: every business already has those.

Rules: two short rules, each a title and one or two sentences, for safety
and for what the receptionist must never do, such as giving repair steps or
diagnosing a problem. Every business already has this rule, so don't repeat
it: "If anyone may be in danger right now, such as a fire, smoke, a gas
smell, or someone hurt, unconscious or not breathing, tell the caller to call
911 now, from outside if they smell gas."

Services: four common bookings, each with a key, a name, a one-sentence
description and a duration in minutes. No prices.

Safety: where a caller may be in danger or something may be damaged, such as
water near electricity, a gas smell, sparks or someone hurt, say only the
first step a utility, fire service or health agency would give, such as
leaving the building or turning off the water if it's safe, then call 911 if
anyone is in danger. Never give steps of a repair. Don't name or invent a
source.

End with a list headed "Safety lines to check" that quotes every sentence
you wrote that tells a caller what to do to stay safe, with the file it's in,
so a person can check each one against a source.
```

## After the draft

- **Sources.** Most drafts get a safety line slightly wrong, such as a distance from a power line, or what to do about a gas smell. The source wins: rewrite the line in its words, or delete the line.
- **Claims.** Read the draft for anything a business would have to confirm. `pnpm starter:build` catches the common words, not every way of saying them.
- **Questions.** Read `questions.yaml` against the guides. A question no section answers is a section to write, or a question to delete.
- **French.** Translate only once the English is reviewed, keeping every key, file name, duration and priority the same. See [Languages](../README.md#languages).
