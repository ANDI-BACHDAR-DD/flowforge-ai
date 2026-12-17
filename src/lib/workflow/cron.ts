// Five fields: minute, hour, day of month, month, day of week. The same format QStash accepts.

const ranges: [min: number, max: number][] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

function validField(field: string, [min, max]: [number, number]): boolean {
  return field.split(",").every((part) => {
    const match = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/.exec(part);
    if (!match) return false;
    if (match[2] !== undefined && Number(match[2]) === 0) return false;
    if (match[1] === "*") return true;
    const [from, to = from] = match[1]!.split("-").map(Number) as [number, number?];
    return from >= min && to <= max && from <= to;
  });
}

export function isValidCron(expression: string): boolean {
  const fields = expression.trim().split(/\s+/);
  return fields.length === 5 && fields.every((f, i) => validField(f, ranges[i]!));
}

/** The shortest pause in minutes between two runs, judged by the minute field: 60 when it names a single minute. */
export function shortestPause(expression: string): number {
  const minutes = new Set<number>();
  for (const part of expression.trim().split(/\s+/)[0]!.split(",")) {
    const [range = "*", step] = part.split("/");
    const [from = 0, to = step ? 59 : from] = range === "*" ? [0, 59] : range.split("-").map(Number);
    for (let m = from; m <= to; m += Number(step ?? 1)) minutes.add(m);
  }
  const sorted = [...minutes].sort((a, b) => a - b);
  return Math.min(...sorted.map((m, i) => (sorted[i + 1] ?? sorted[0]! + 60) - m));
}

export const timezones = { "Asia/Jakarta": "WIB", "Asia/Makassar": "WITA", "Asia/Jayapura": "WIT", UTC: "UTC" } as const;

export type Schedule = { every: "hour" | "day" | "weekday"; time: string } | { every: "custom"; time: string };

/** Recognises the schedules the editor can build with a menu and a clock. Anything else is "custom". */
export function readSchedule(cron: string): Schedule {
  const match = /^(\d{1,2}) (\*|\d{1,2}) \* \* (\*|1-5)$/.exec(cron.trim());
  const time = match && match[2] !== "*" ? `${match[2]!.padStart(2, "0")}:${match[1]!.padStart(2, "0")}` : "08:00";
  if (!match || !isValidCron(cron)) return { every: "custom", time };
  if (match[2] === "*") return match[3] === "*" ? { every: "hour", time } : { every: "custom", time };
  return { every: match[3] === "*" ? "day" : "weekday", time };
}

export function writeSchedule({ every, time }: Schedule): string {
  const [hour = 8, minute = 0] = time.split(":").map(Number);
  if (every === "hour") return "0 * * * *";
  return `${minute} ${hour} * * ${every === "weekday" ? "1-5" : "*"}`;
}

/** The value stored next to the workflow. QStash reads the time zone from the prefix. */
export const cronWithZone = (cron: string, timezone: string) => `CRON_TZ=${timezone} ${cron.trim()}`;
