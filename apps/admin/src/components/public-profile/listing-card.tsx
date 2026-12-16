import type { ListingFact } from "@/lib/public-profile-page";

import { HAIRLINE, SECTION_TITLE } from "./profile-styles";

/**
 * A listing's details on its page, first among the page's details: a row a
 * detail, its name on the left and its value on the right, as the hours list
 * writes a day.
 */
export function ListingCard({ title, facts }: { title: string; facts: ListingFact[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 id="profile-listing" className={SECTION_TITLE}>{title}</h2>
      <dl aria-labelledby="profile-listing" className={`flex flex-col border-t ${HAIRLINE}`}>
        {facts.map((fact) => (
          <div key={fact.key} className={`flex items-baseline justify-between gap-4 border-b ${HAIRLINE} py-2.5`}>
            <dt>{fact.label}</dt>
            <dd className="min-w-0 text-right font-[650] tabular-nums [overflow-wrap:anywhere]">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
