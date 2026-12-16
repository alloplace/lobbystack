import { isUuid, weekdays, type ApiHoursWindow } from "@lobbystack/shared";

import { stringValue, type Command, type Values } from "./command";
import { CliError } from "./errors";
import { formatTable, print } from "./output";

// Opening hours, day by day: the business's (hours get, hours set) and a
// receptionist's own (receptionists hours, set-hours, remove-hours). The API
// replaces a whole week, so set and set-hours read the week first and send it
// back with only the days named changed.

const windowPattern = /^((?:[01]\d|2[0-3]):[0-5]\d|24:00)-((?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

function hoursTable(hours: readonly ApiHoursWindow[]): string {
  return formatTable(weekdays.map((day) => ({ day, hours: hours.filter((window) => window.day === day).map((window) => `${window.open}-${window.close}`).join(", ") || "closed" })), [{ key: "day", label: "Day" }, { key: "hours", label: "Hours" }]);
}

/** A flag for each day, as hours set and receptionists set-hours take them. */
const dayOptions = Object.fromEntries(weekdays.map((day) => [day, { type: "string" as const, placeholder: "<hours>", description: day === "sunday" ? "HH:MM-HH:MM, two windows separated by a comma for a break, or closed." : "" }]));

/** The days the flags name, each with its new windows; closed gives none. */
function daysNamed(values: Values, usage: string): Map<string, ApiHoursWindow[]> {
  const changed = new Map<string, ApiHoursWindow[]>();
  for (const day of weekdays) {
    const raw = stringValue(values, day);
    if (raw === undefined) continue;
    changed.set(day, raw.trim() === "closed" ? [] : raw.split(",").map((part) => {
      const match = windowPattern.exec(part.trim());
      if (!match) throw new CliError(`--${day} takes HH:MM-HH:MM, such as 09:00-17:00, two of them separated by a comma, or closed.`);
      return { day, open: match[1]!, close: match[2]! };
    }));
  }
  if (!changed.size) throw new CliError(`Name at least one day.\nUsage: ${usage}`);
  return changed;
}

/** The week with the days named changed and the others as they were. */
const withDays = (current: readonly ApiHoursWindow[], changed: Map<string, ApiHoursWindow[]>) => weekdays.flatMap((day) => changed.get(day) ?? current.filter((window) => window.day === day));

export const hoursGet = (path: string): Command => ({
  summary: "Show the opening hours, day by day.",
  usage: `lobbystack ${path}`,
  operations: ["getBusiness"],
  async run({ output, connect }) {
    const { client } = await connect();
    const { hours } = (await client.call("getBusiness")).data;
    print(output, hours, () => hoursTable(hours));
  },
});

export const hoursSet = (path: string): Command => {
  const usage = `lobbystack ${path} [--monday 09:00-17:00] [--saturday 10:00-14:00] [--sunday closed] ...`;
  return {
    summary: "Change the opening hours of the days named. The other days keep theirs.",
    usage,
    options: dayOptions,
    operations: ["getBusiness", "updateBusiness"],
    async run({ output, values, positionals, connect }) {
      if (positionals.length) throw new CliError(`Usage: ${usage}`);
      const changed = daysNamed(values, usage);
      const { client } = await connect();
      // The API replaces the whole week, so the days left out are sent as they are.
      const hours = withDays((await client.call("getBusiness")).data.hours, changed);
      const business = (await client.call("updateBusiness", { body: { hours } })).data;
      print(output, business.hours, () => hoursTable(business.hours));
    },
  };
};

/** The receptionist id a command names, checked before anything is sent. */
function receptionistArgument(positionals: readonly string[], usage: string): string {
  const [id, ...extra] = positionals;
  if (!id || extra.length) throw new CliError(`Usage: ${usage}`);
  if (!isUuid(id)) throw new CliError("<receptionist_id> must be a receptionist id, a UUID such as 7c1e0c52-6f0b-4a56-9d0e-2f5b8a1c3d4e. lobbystack receptionists list shows them.");
  return id;
}

const receptionistWeek = (week: { own: boolean; hours: readonly ApiHoursWindow[] }) => `${week.own ? "Its own opening hours." : "The business's opening hours: it has none of its own."}\n${hoursTable(week.hours)}`;
const receptionistArguments = [{ name: "receptionist_id", description: "The receptionist, from lobbystack receptionists list." }];

export const receptionistHoursGet = (path: string): Command => {
  const usage = `lobbystack ${path} <receptionist_id>`;
  return {
    summary: "Show the opening hours a receptionist answers by, day by day: its own, or the business's.",
    usage,
    arguments: receptionistArguments,
    operations: ["getReceptionistHours"],
    async run({ output, positionals, connect }) {
      const receptionistId = receptionistArgument(positionals, usage);
      const { client } = await connect();
      const week = (await client.call("getReceptionistHours", { params: { receptionist_id: receptionistId } })).data;
      print(output, week, () => receptionistWeek(week));
    },
  };
};

export const receptionistHoursSet = (path: string): Command => {
  const usage = `lobbystack ${path} <receptionist_id> [--saturday 10:00-14:00] [--sunday closed] ...`;
  return {
    summary: "Give a receptionist opening hours of its own, changing the days named. The other days keep the hours it answers by now.",
    usage,
    arguments: receptionistArguments,
    options: dayOptions,
    notes: "Its calls and chats then say it's open by these hours, and the appointments they book must fit them. The default receptionist keeps the business's hours: change those with lobbystack hours set.",
    operations: ["getReceptionistHours", "replaceReceptionistHours"],
    async run({ output, values, positionals, connect }) {
      const receptionistId = receptionistArgument(positionals, usage);
      const changed = daysNamed(values, usage);
      const { client } = await connect();
      const params = { receptionist_id: receptionistId };
      // It starts from the week it answers by, its own or the business's, and the API replaces the whole week.
      const hours = withDays((await client.call("getReceptionistHours", { params })).data.hours, changed);
      if (!hours.length) throw new CliError(`That closes every day, which isn't a week of its own. To give it the business's hours again, run lobbystack receptionists remove-hours ${receptionistId}.`);
      const week = (await client.call("replaceReceptionistHours", { params, body: { hours } })).data;
      print(output, week, () => receptionistWeek(week));
    },
  };
};

export const receptionistHoursRemove = (path: string): Command => {
  const usage = `lobbystack ${path} <receptionist_id>`;
  return {
    summary: "Take a receptionist's own opening hours away, so it answers by the business's again.",
    usage,
    arguments: receptionistArguments,
    operations: ["deleteReceptionistHours"],
    async run({ output, positionals, connect }) {
      const receptionistId = receptionistArgument(positionals, usage);
      const { client } = await connect();
      const removed = (await client.call("deleteReceptionistHours", { params: { receptionist_id: receptionistId } })).data;
      print(output, removed, () => `Removed the opening hours of ${String(removed.id)}. It answers by the business's hours again.`);
    },
  };
};
