import { weekdays, type ApiHoursWindow, type HoursWindow } from "@lobbystack/shared";

// Opening hours as the v1 API writes them, a day by name and times as HH:MM,
// and back into the domain's minutes: the business's (GET and PATCH
// /business) and a receptionist's own (/receptionists/{receptionist_id}/hours).
// resources.ts gives them out with the other resources.

export function minutesToClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function clockToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

/** Opening windows as the v1 API writes them. Windows that aren't one are left out. */
export function serializeHoursWindows(windows: ReadonlyArray<HoursWindow>): ApiHoursWindow[] {
  return windows.flatMap((row): ApiHoursWindow[] => {
    const day = weekdays[row.dayOfWeek];
    return day && row.closeMinutes > row.openMinutes ? [{ day, open: minutesToClock(row.openMinutes), close: minutesToClock(row.closeMinutes) }] : [];
  });
}

/** v1 opening windows in the domain's minutes. */
export function hoursWindowsFromApi(windows: ReadonlyArray<ApiHoursWindow>): HoursWindow[] {
  return windows.map((window) => ({ dayOfWeek: weekdays.indexOf(window.day), openMinutes: clockToMinutes(window.open), closeMinutes: clockToMinutes(window.close) }));
}
