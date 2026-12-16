import { apiReceptionistLocationFieldOf, checkReceptionistLocation, NO_LISTING_DETAILS, receptionistLocationFromApi, type ApiHoursWindow, type ApiReceptionistLocationUpdate, type ReceptionistLocationFields } from "@lobbystack/shared";

import { ApiError } from "./errors";
import { nameKey } from "./manifest";
import { apply, fail, sameName, sameValue, sendOnce, sortedHours, type Run } from "./onboardSteps";
import type { Row } from "./operations";

// The manifest's receptionist and receptionists: the default receptionist's
// settings, the others found again by name with their own settings, each
// one's own location (docs/features/receptionists.md#give-each-receptionist-its-location)
// and the others' own opening hours
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours).

/** The default receptionist's settings, which the business's are part of, then its own location. */
export async function syncReceptionist(run: Run): Promise<void> {
  if (!run.manifest.receptionist) return;
  const { location, ...wanted } = run.manifest.receptionist;
  // A section with only a location, or nothing, has no settings to read: they're unchanged.
  if (!Object.keys(wanted).length) run.log({ step: "receptionist", action: "unchanged", detail: "" });
  else {
    const current = (await run.client.call("getReceptionist")).data as Row;
    const changes = Object.fromEntries(Object.entries(wanted).filter(([field, value]) => value !== undefined && !sameValue(value, current[field])));
    await apply(run, "receptionist", Object.keys(changes), async () => { await run.client.call("updateReceptionist", { body: changes }); });
  }
  if (location === undefined) return;
  const main = ((await run.client.call("listReceptionists")).data as Row[]).find((row) => row.is_default === true);
  if (main) await syncLocation(run, String(main.name), main, location);
}

/** A receptionist's own settings, compared with what it has. One the run is about to add has none to read. */
async function syncReceptionistSettings(run: Run, name: string, receptionistId: string | undefined, wanted: Row): Promise<void> {
  const step = `receptionist ${name}`;
  const fields = Object.keys(wanted).filter((field) => wanted[field] !== undefined);
  if (!receptionistId) return run.log({ step, action: "would set", detail: fields.join(", ") });
  const current = (await run.client.call("getReceptionist", { query: { receptionist_id: receptionistId } })).data as Row;
  const changes = Object.fromEntries(fields.filter((field) => !sameValue(wanted[field], current[field])).map((field) => [field, wanted[field]]));
  await apply(run, step, Object.keys(changes), async () => { await run.client.call("updateReceptionist", { query: { receptionist_id: receptionistId }, body: changes }); });
}

/**
 * The receptionists besides the default one, found again by name. A new one
 * is added with its location in the same request, so a location the API
 * refuses adds neither, and where receptionists are listings one without an
 * address isn't added; one the business has gets the fields that differ, then
 * its own settings, then its own opening hours, which POST /receptionists
 * doesn't take. An archived one is left as it is: restoring it is the
 * owner's call. The plan's receptionists all in use waits for the paid plan
 * the manifest buys; any other refusal is reported, and the run goes on. An
 * entry named like the default receptionist is refused: it isn't one of the
 * others.
 */
export async function syncReceptionists(run: Run): Promise<void> {
  const wanted = run.manifest.receptionists;
  if (!wanted?.length) return;
  const current = [
    ...((await run.client.call("listReceptionists")).data as Row[]),
    ...((await run.client.call("listReceptionists", { query: { archived: true } })).data as Row[]),
  ];
  for (const { settings, location, hours, ...receptionist } of wanted) {
    const step = `receptionist:${nameKey(receptionist.name)}`;
    let existing = current.find((row) => sameName(row.name, receptionist.name));
    if (existing?.is_default) {
      delete run.state.keys[step];
      fail(run, `${receptionist.name} is the default receptionist, which receptionists leaves out: its settings go in receptionist, and its name and description are changed on AI agents.`);
      continue;
    }
    if (existing?.archived_at) {
      delete run.state.keys[step];
      run.log({ step: "receptionists", action: "archived", detail: receptionist.name });
      run.notes.push(`${receptionist.name} is archived, so the run left it as it is. Restore it on AI agents, or with lobbystack receptionists restore ${String(existing.id)}, and run again.`);
      continue;
    }
    let added = false;
    try {
      if (!existing) {
        if (run.plan) {
          run.log({ step: "receptionists", action: "would add", detail: receptionist.name });
          if (settings) await syncReceptionistSettings(run, receptionist.name, undefined, settings);
          if (location !== undefined) await syncLocation(run, receptionist.name, undefined, location);
          if (hours !== undefined) await syncHours(run, receptionist.name, undefined, hours);
          continue;
        }
        // Its location goes with it, as the dialog saves its Location section: the fields with a value.
        const place = location ? locationChanges(null, withPageCountry(run, location, null)) : {};
        const body = Object.keys(place).length ? { ...receptionist, location: place } : receptionist;
        existing = (await sendOnce(run, step, async (key) => await run.client.call("createReceptionist", { body, idempotencyKey: key }))).data as Row;
        await run.save();
        run.log({ step: "receptionists", action: "added", detail: receptionist.name });
        if (Object.keys(place).length) run.log({ step: `location ${receptionist.name}`, action: "added", detail: Object.keys(place).join(", ") });
        added = true;
      } else {
        delete run.state.keys[step];
        const found = existing;
        const changes = Object.fromEntries(Object.entries(receptionist).filter(([field, value]) => value !== undefined && !sameValue(value, found[field])));
        await apply(run, `receptionist ${receptionist.name}`, Object.keys(changes), async () => { await run.client.call("updateReceptionistProfile", { params: { receptionist_id: String(found.id) }, body: changes }); });
      }
      if (settings) await syncReceptionistSettings(run, receptionist.name, String(existing.id), settings);
      if (location !== undefined && !added) await syncLocation(run, receptionist.name, existing, location);
      if (hours !== undefined) await syncHours(run, receptionist.name, existing, hours);
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 && error.details.some((detail) => detail.path.startsWith("location."))) {
        delete run.state.keys[step];
        fail(run, `${receptionist.name}'s location: ${error.message}`);
        continue;
      }
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      // A paid plan the manifest buys may include more receptionists, so the next run, after the checkout, tries again. Other refusals, such as a page address already taken, need a change to the manifest.
      if (run.planPending && error.code === "plan_limit_reached") run.log({ step: "receptionists", action: "waiting", detail: `${receptionist.name}: ${error.message}` });
      else fail(run, `${receptionist.name}: ${error.message}`);
    }
  }
}

const locationFields = [
  "unit_number", "street_number", "street_name", "city", "state_or_province", "postal_code", "country_code", "summary",
  "list_price", "list_price_currency", "standard_status", "bedrooms_total", "bathrooms_total_integer", "living_area", "living_area_units", "year_built", "listing_id",
] as const;

/**
 * The fields the manifest names whose value the location doesn't have yet,
 * compared in the spelling the API saves, so v6c0a1 against V6C 0A1 changes
 * nothing. A new location takes the fields with a value.
 */
function locationChanges(current: Row | null, wanted: ApiReceptionistLocationUpdate): Row {
  const named = locationFields.filter((field) => wanted[field] !== undefined);
  if (!current) return Object.fromEntries(named.filter((field) => wanted[field] !== null).map((field) => [field, wanted[field]]));
  const merged = receptionistLocationFromApi(Object.fromEntries(locationFields.map((field) => [field, wanted[field] !== undefined ? wanted[field] : (current[field] ?? null)])) as ApiReceptionistLocationUpdate);
  const { location } = checkReceptionistLocation({ unitNumber: null, streetNumber: null, streetName: null, city: null, stateOrProvince: null, postalCode: null, summary: null, ...NO_LISTING_DETAILS, ...merged, countryCode: String(merged.countryCode ?? "") } as ReceptionistLocationFields);
  const saved = Object.fromEntries(Object.entries(location).map(([field, value]) => [apiReceptionistLocationFieldOf[field as keyof ReceptionistLocationFields], value]));
  return Object.fromEntries(named.filter((field) => saved[field] !== current[field]).map((field) => [field, wanted[field]]));
}

/**
 * A location without a country, where the receptionist has none yet, takes
 * the one the manifest gives the business page. The API would take the
 * page's own, but a run saves the receptionists before the page, so a new
 * business's page has no country yet when they are saved.
 */
function withPageCountry(run: Run, wanted: ApiReceptionistLocationUpdate, current: Row | null): ApiReceptionistLocationUpdate {
  const country = run.manifest.public_profile?.address?.country_code;
  return wanted.country_code === undefined && !current?.country_code && country ? { ...wanted, country_code: country } : wanted;
}

/**
 * A receptionist's own location, as the manifest gives it: the fields it names
 * change and the rest keep theirs; null removes it. The receptionist's row, from
 * GET /receptionists, says what it has, and is missing for one --plan would
 * add. A location the API refuses is reported, and the run goes on.
 */
async function syncLocation(run: Run, name: string, receptionist: Row | undefined, wanted: ApiReceptionistLocationUpdate | null): Promise<void> {
  const step = `location ${name}`;
  const current = receptionist?.location && typeof receptionist.location === "object" ? receptionist.location as Row : null;
  if (wanted === null) {
    if (!current) return run.log({ step, action: "unchanged", detail: "" });
    if (run.plan) return run.log({ step, action: "would remove", detail: "" });
    try {
      await run.client.call("deleteReceptionistLocation", { params: { receptionist_id: String(receptionist!.id) } });
    } catch (error) {
      // Where receptionists are listings, a listing keeps its address: a 409.
      if (error instanceof ApiError && (error.status === 400 || error.status === 409)) return fail(run, `${name}'s location: ${error.message}`);
      throw error;
    }
    return run.log({ step, action: "removed", detail: "" });
  }
  const changes = locationChanges(current, withPageCountry(run, wanted, current));
  const fields = Object.keys(changes).join(", ");
  if (!Object.keys(changes).length) return run.log({ step, action: "unchanged", detail: "" });
  if (!receptionist || run.plan) return run.log({ step, action: current ? "would update" : "would add", detail: fields });
  try {
    await run.client.call("updateReceptionistLocation", { params: { receptionist_id: String(receptionist.id) }, body: changes });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) return fail(run, `${name}'s location: ${error.message}`);
    throw error;
  }
  run.log({ step, action: current ? "updated" : "added", detail: fields });
}

/**
 * A receptionist's own week, as the manifest gives it: replaced whole when it
 * differs from the week it has, in any order; an empty list gives it the
 * business's hours again. The receptionist's row, from GET /receptionists,
 * says what it has (hours null: the business's), and is missing for one
 * --plan would add. A week the API refuses is reported, and the run goes on.
 */
async function syncHours(run: Run, name: string, receptionist: Row | undefined, wanted: readonly ApiHoursWindow[]): Promise<void> {
  const step = `hours ${name}`;
  const current = Array.isArray(receptionist?.hours) ? sortedHours(receptionist.hours as ApiHoursWindow[]) : [];
  const week = sortedHours(wanted);
  if (sameValue(week, current)) return run.log({ step, action: "unchanged", detail: "" });
  const detail = week.map((window) => `${window.day} ${window.open}-${window.close}`).join(", ");
  if (!receptionist || run.plan) return run.log({ step, action: !week.length ? "would remove" : current.length ? "would update" : "would set", detail });
  const receptionistId = String(receptionist.id);
  try {
    if (week.length) await run.client.call("replaceReceptionistHours", { params: { receptionist_id: receptionistId }, body: { hours: week } });
    else await run.client.call("deleteReceptionistHours", { params: { receptionist_id: receptionistId } });
  } catch (error) {
    // The default receptionist keeps the business's hours (a 409), and a week that isn't one is a 400.
    if (error instanceof ApiError && (error.status === 400 || error.status === 409)) return fail(run, `${name}'s hours: ${error.message}`);
    throw error;
  }
  run.log({ step, action: !week.length ? "removed" : current.length ? "updated" : "set", detail });
}
