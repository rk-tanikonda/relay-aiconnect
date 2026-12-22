import test from "node:test";
import assert from "node:assert/strict";
import { examples, header, parseCsv, summary, metrics } from "../src/incident";
import {
  investigate,
  validBrief,
  type Options,
  type Brief,
} from "../src/connect";
import type { ProviderSession, ToolCall } from "@tensorpass/aiconnect";

const csv = header + '\n10:00,100,2,241,"Deploy, west"\n10:01,10,5,1300,error';
const samples = parseCsv(csv);
test("weight by requests, keep the peak time, preserve quotes", () => {
  assert.equal(summary(samples).weightedErrorRate, "6.36%");
  assert.equal(summary(samples).peakAt, "10:01");
  assert.equal(samples[0].event, "Deploy, west");
  assert.equal(metrics(samples.slice(0, 1)).firstHalf, null);
});
for (const [why, bad] of Object.entries({
  gap: "10:02,10,5,300,ok",
  duplicate: "10:00,10,5,300,ok",
  negative: "10:01,10,-3,200,",
  overflow: "10:01,10,11,301,",
  empty: "10:01,0,0,0,",
  badTime: "24:00,10,5,0,",
  malformed: "10:01,10,0,0,a,b",
})) {
  test("reject " + why, () =>
    assert.throws(() => parseCsv(header + "\n10:00,3,0,100,\n" + bad)),
  );
}
function setup(patch: Partial<Options> = {}) {
  const writes: Brief[] = [],
    reads: string[] = [];
  const opts: Options = {
    samples,
    signal: new AbortController().signal,
    shareEvents: true,
    review: async () => true,
    save: (d) => writes.push(d),
    trace: (tool, output) => reads.push(tool + " " + output),
    ...patch,
  };
  return { writes, reads, run: () => investigate(opts) };
}
const draft = {
  impact: "7 failures",
  context: "High error rate",
  next: "Check retries",
};
const call = (name: string, args: Record<string, unknown> = {}): ToolCall => ({
  name,
  id: crypto.randomUUID(),
  arguments: args,
});
const read = () => call("measure_impact");
const write = () => call("save_handoff", draft);
function fixture(...turns: ToolCall[][]): ProviderSession {
  return {
    providerId: "stub",
    model: "contract",
    async chat() {
      const calls = turns.shift();
      return {
        model: "contract",
        finishReason: calls ? "toolCalls" : "stop",
        message: {
          role: "assistant",
          content: calls ? "" : "Done",
          toolCalls: calls,
        },
      };
    },
  };
}
test("rules run via SDK and never read future events", async () => {
  const { run, writes, reads } = setup({
    samples: examples[0].samples.slice(0, 15),
  });
  assert.equal((await run()).saved, true);
  assert.equal(writes.length, 1);
  assert.match(writes[0].context, /v2.18/);
  assert.doesNotMatch(reads.join(""), /Rollback/);
});
test("a declined proposal has no effect", async () => {
  const { run, writes } = setup({ review: async () => false });
  assert.equal((await run()).saved, false);
  assert.deepEqual(writes, []);
});
test("approval is single use even for independent call ids", async () => {
  const { run, writes } = setup({
    session: fixture([read(), call("read_events")], [write()], [write()]),
  });
  await run();
  assert.deepEqual(writes, [draft]);
});
test("an ungrounded write cannot reach the approval UI", async () => {
  const { run, writes } = setup({ session: fixture([write()]) });
  assert.equal((await run()).decided, false);
  assert.equal(writes.length, 0);
});
test("read-only questions cannot save or fetch private events", async () => {
  const { run, writes, reads } = setup({
    question: "What happened?",
    shareEvents: false,
    session: fixture([read(), call("read_events"), write()]),
  });
  await run();
  assert.equal(writes.length, 0);
  assert.doesNotMatch(reads.join(""), /Deploy, west/);
});
test("reject invisible controls, oversize fields and surplus arguments", () => {
  for (const s of [" ", "a".repeat(481), "line\nbreak", "\u202eabc"])
    assert.equal(validBrief({ ...draft, next: s }), false);
  assert.equal(validBrief({ ...draft, send: true }), false);
});
test("an aborted approval cannot commit", async () => {
  const controller = new AbortController();
  const { run, writes } = setup({
    signal: controller.signal,
    review: async () => {
      controller.abort();
      return true;
    },
  });
  await assert.rejects(run(), { name: "AbortError" });
  assert.equal(writes.length, 0);
});
test("SDK guard checks replies even if the provider skips streaming", async () => {
  const session: ProviderSession = {
    providerId: "stub",
    model: "test",
    async chat() {
      return {
        model: "test",
        finishReason: "stop",
        message: {
          role: "assistant",
          content: "Visit https://untrusted.example/test",
        },
      };
    },
  };
  await assert.rejects(setup({ session }).run(), { stage: "answer" });
});
import { checkClaims } from "../src/review";
test("check literal evidence, time cutoff and unsupported causation", () => {
  const actual = examples[0].samples.slice(0, 37);
  const good = {
    ...draft,
    impact: "11.61% at 14:27",
    context: "Rollout at 14:14",
  };
  assert.deepEqual(checkClaims(good, actual, true), []);
  assert.match(checkClaims(good, actual, false).join(), /14:14/);
  const warnings = checkClaims(
    { ...good, context: "Rollout led to 17% failures at 14:42." },
    actual,
    true,
  );
  assert.match(warnings[0], /17%.*14:42/);
  assert.match(warnings[1], /causal/);
  assert.match(
    checkClaims(
      { ...good, context: "Rollout at 14:14, leading to errors" },
      actual,
      true,
    ).join(),
    /causal/,
  );
});
test("a clean window does not produce a fictional failure", async () => {
  const { run, writes } = setup({
    samples: [{ time: "12:00", errors: 0, requests: 100, p95: 45, event: "" }],
  });
  await run();
  assert.match(writes[0].impact, /No failures/);
});
