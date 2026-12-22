// Optional integration check. Uses synthetic data and an already installed local model.
import assert from "node:assert/strict";
import { type ProviderSession, type ToolCall } from "@tensorpass/aiconnect";
import { examples } from "../src/incident";
import { investigate } from "../src/connect";

const model = process.env.RELAY_MODEL || "qwen3:4b-instruct-2507-q4_K_M";
const session: ProviderSession = {
  model,
  providerId: "ollama",
  async chat({ messages, tools, signal }) {
    const response = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        options: { temperature: 0, num_ctx: 8192, num_predict: 650 },
        messages: messages.map((m) => ({
          role: m.role,
          content: m.content,
          tool_name: m.role === "tool" ? m.name : undefined,
          tool_calls:
            m.role === "assistant"
              ? m.toolCalls?.map((c) => ({
                  function: { name: c.name, arguments: c.arguments },
                }))
              : undefined,
        })),
        tools: tools?.map((t) => ({
          type: "function",
          function: {
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
          },
        })),
      }),
    });
    if (!response.ok) throw Error(await response.text());
    const { message } = await response.json();
    const toolCalls: ToolCall[] | undefined = message.tool_calls?.map(
      (c: { function: Omit<ToolCall, "id"> }) => ({
        ...c.function,
        id: crypto.randomUUID(),
      }),
    );
    return {
      model,
      finishReason: toolCalls?.length ? "toolCalls" : "stop",
      message: { role: "assistant", content: message.content, toolCalls },
    };
  },
};
const options = {
  samples: examples[0].samples.slice(0, 37),
  shareEvents: true,
  session,
  signal: AbortSignal.timeout(120000),
  review: async () => true,
  save: console.log,
  trace: (name: string) => console.log(name),
};
const result = await investigate(options);
console.log(result);
assert.ok(result.saved);
const answer = await investigate({
  ...options,
  shareEvents: false,
  question: "At what minute did the error rate peak? Give the time in UTC.",
});
console.log(answer);
assert.ok(answer.hasEvidence);
assert.match(answer.answer, /14:27/);
