import { events, metrics, type Sample } from "./incident";
import type { Brief } from "./connect";

// A literal cross-check, deliberately independent of the model. This cannot prove causality
// or catch a figure quoted in the wrong context.
export function checkClaims(
  draft: Brief,
  samples: Sample[],
  includeEvents: boolean,
) {
  const evidence = JSON.stringify([
    metrics(samples),
    includeEvents ? events(samples).slice(-20) : [],
  ]);
  const literals = (s: string) =>
    s.match(/\b\d{1,2}:\d{2}\b|\b\d+(?:\.\d+)?%/g) ?? [];
  const seen = new Set(literals(evidence));
  const prose = Object.values(draft).join(" ");
  const missing = [
    ...new Set(literals(prose).filter((token) => !seen.has(token))),
  ];
  const notes: string[] = [];
  if (missing.length)
    notes.push(
      "Check figures absent from the tool results — " +
        missing.join(", ") +
        ".",
    );
  if (
    /\b(caused?|led to|leading to|leads? to|responsible for|root cause|because of|due to|triggered|resulted in|causing|causal|fixed by)\b/i.test(
      prose,
    )
  ) {
    notes.push(
      "Check the causal wording. Timing alone cannot establish what caused this incident.",
    );
  }
  return notes;
}
