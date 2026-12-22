export interface Sample {
  time: string;
  requests: number;
  errors: number;
  p95: number;
  event: string;
}
export interface Incident {
  id: string;
  name: string;
  samples: Sample[];
  start: number;
}
export type Metric = "rate" | "p95" | "requests";
export const rate = (s: Sample) => (100 * s.errors) / s.requests;
export const value = (s: Sample, m: Metric) => (m === "rate" ? rate(s) : s[m]);
export const percent = (n: number) =>
  n > 0 && n < 0.01 ? "<0.01%" : Number(n.toFixed(2)) + "%";
export const count = (n: number) => n.toLocaleString("en-US");
export function summary(samples: Sample[]) {
  if (!samples.length) throw Error("Choose a non-empty range.");
  const requests = samples.reduce((n, s) => n + s.requests, 0);
  const errors = samples.reduce((n, s) => n + s.errors, 0);
  const peak = samples.reduce((a, b) => (rate(a) >= rate(b) ? a : b));
  const last = samples.at(-1)!;
  return {
    from: samples[0].time,
    to: last.time,
    requests,
    errors,
    weightedErrorRate: percent((100 * errors) / requests),
    peakErrorRate: percent(rate(peak)),
    peakAt: peak.time,
    currentErrorRate: percent(rate(last)),
    currentP95ms: last.p95,
  };
}
export function events(samples: Sample[]) {
  return samples
    .filter((s) => s.event)
    .map(({ time, event }) => ({ time, event }));
}
export function metrics(samples: Sample[]) {
  const half = Math.floor(samples.length / 2);
  return {
    total: summary(samples),
    firstHalf: half ? summary(samples.slice(0, half)) : null,
    secondHalf: half ? summary(samples.slice(half)) : null,
  };
}
export const header = "time,requests,errors,p95_ms,event";
export function parseCsv(input: string): Sample[] {
  const [first, ...rows] = input
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (first !== header) throw Error("Expected the header " + header);
  if (rows.length < 2 || rows.length > 1440)
    throw Error("Use 2 to 1,440 rows from one UTC day.");
  let previous = -1;
  return rows.map((row, i) => {
    const match =
      /^([01]\d|2[0-3]):([0-5]\d),(\d+),(\d+),(\d+),(?:"((?:[^"]|"")*)"|([^",]*))$/.exec(
        row,
      );
    const fail = (why: string) => Error("Line " + (i + 2) + " · " + why);
    if (!match)
      throw fail(
        "Use HH:MM and whole numbers. Quote events containing commas.",
      );
    const [, hour, minute, r, e, p, quoted, plain] = match;
    const tick = Number(hour) * 60 + Number(minute);
    if (i && tick !== previous + 1)
      throw fail("Use consecutive minutes in ascending order.");
    previous = tick;
    const requests = Number(r),
      errors = Number(e),
      p95 = Number(p);
    if (requests < 1 || requests > 1e9 || errors > requests || p95 > 86400000)
      throw fail("Check volume, error count and latency.");
    const event = (quoted ?? plain).replaceAll('""', '"').trim();
    if (
      event.length > 180 ||
      /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(event)
    )
      throw fail("Use up to 180 printable characters per event.");
    return { time: hour + ":" + minute, requests, errors, p95, event };
  });
}
function example(
  id: string,
  name: string,
  hour: string,
  curve: number[],
  log: Record<number, string>,
  start: number,
  volume: number,
): Incident {
  const samples = curve.map((v, i) => {
    const requests = volume + ((i * 79) % 310) - 150;
    return {
      time: hour + ":" + String(i).padStart(2, "0"),
      requests,
      errors: Math.round((requests * v) / 100),
      p95: Math.round(160 + v * 91 + ((i * 31) % 70)),
      event: log[i] ?? "",
    };
  });
  return { id, name, samples, start };
}
export const examples = [
  example(
    "INC-042",
    "Checkout timeouts",
    "14",
    [
      0.25, 0.4, 0.31, 0.36, 0.22, 0.47, 0.31, 0.25, 0.3, 0.42, 0.44, 0.37, 0.5,
      0.39, 0.33, 0.62, 1.3, 2.1, 1.8, 3.6, 4.1, 3.4, 5.6, 7.2, 6.9, 8.5, 8.1,
      11.6, 9.3, 10.1, 8.8, 9.4, 7.3, 8.6, 7.5, 8.2, 6.9, 7.4, 5.1, 4.6, 3.3,
      3.9, 1.8, 1.2, 0.73, 0.44, 0.32, 0.5, 0.36, 0.27, 0.3, 0.23, 0.2, 0.21,
      0.24, 0.36, 0.2, 0.29, 0.25, 0.3,
    ],
    {
      0: "Checkout API under normal load",
      14: "Checkout v2.18 rolled out to all hosts",
      17: "Error rate crossed the 2% alert threshold",
      23: "Payment retries exhausted on two hosts",
      27: "Connection pool reached capacity",
      32: "On-call paused the rollout pipeline",
      36: "Rollback to v2.17 started",
      42: "Rollback completed across all hosts",
      47: "Payment retries back within budget",
      59: "No further alerts during observation",
    },
    36,
    2400,
  ),
  example(
    "INC-041",
    "Search index lag",
    "09",
    [
      0.2, 0.1, 0.3, 0.2, 0.2, 0.4, 0.2, 0.6, 1.4, 2.3, 3.4, 2.7, 3.2, 3.6, 4.1,
      3.7, 4.8, 4.9, 5.1, 4.7, 4.3, 4.2, 3.8, 3.4, 2.2, 1.8, 1.1, 0.5, 0.4, 0.4,
      0.2,
    ],
    {
      0: "Index workers healthy",
      6: "Bulk import started",
      9: "Search latency alert fired",
      15: "Index queue passed 80,000 jobs",
      20: "Bulk import paused",
      24: "Two more workers online",
      30: "Queue drained",
    },
    20,
    4200,
  ),
  example(
    "INC-040",
    "Webhook delivery failures",
    "17",
    [
      0.2, 0.1, 0.2, 0.4, 2.2, 7.1, 12.3, 14.6, 9.1, 5.4, 2, 0.9, 0.4, 0.3, 0.2,
      0.2, 0.6, 2.8, 5.4, 11.2, 15.7, 16.8, 14.3, 11.6, 7.4, 4.3, 2.1, 1.6, 1.2,
      1.5, 1.2,
    ],
    {
      0: "Delivery queue stable",
      4: "Downstream endpoint returned 429s",
      8: "Retry delay doubled",
      14: "Backlog fell below 100 jobs",
      18: "Second wave of rate limits",
      22: "Per-host concurrency capped",
      30: "Delivery errors still above baseline",
    },
    22,
    980,
  ),
];
