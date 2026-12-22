# Relay

[Open the incident replay](https://rk-tanikonda.github.io/relay-aiconnect/) · [Inspect the AI Connect integration](src/connect.ts) · [Download a sample CSV](public/checkout.csv)

At 14:36 UTC, checkout is timing out and a rollback has just started. What can you tell the next engineer without looking at the next 23 minutes?

Relay lets you move through a request log one minute at a time. The chart, event list and tools all stop at the same point. The incident data in the three examples is synthetic. You can also import your own minute series.

![The checkout replay at 14:36 UTC with later observations hidden](docs/replay.png)

## Try the handoff

1. Choose **Prepare handoff**. The first 37 minutes contain 3,524 failures in 88,434 requests. Compare the draft with the evidence. Decline it once and check that **Saved** stays at zero.
2. Run it again and approve. Open **Tool activity** to inspect what each tool returned. Use **Saved** to copy or export the brief.
3. Choose **To end**. The new interval adds 788 failures in 55,576 requests. Its 1.42% rate differs from the last minute's 0.31%. The handoff you saved still ends at 14:36.
4. Try **Webhook delivery failures**. Move to 17:14, then advance to 17:21. An apparently healthy interval can sit between two waves of failures.

## Two ways to run it

**Local rules** work immediately. A deterministic [ProviderSession](src/connect.ts) requests tools through the real AI Connect conversation loop and composes a brief from their results. There is no model call in this mode.

**AI Wallet** uses the visitor's own account. [Install and configure AI Wallet](https://github.com/tensorpass/aiconnect#try-it-in-one-minute), then choose **Connect AI**. Try asking “Which half of this window had more failures, and by how much?” Use a model with tool support. Your provider's usage limits and charges apply. Each question starts a fresh run.

Relay uses the headless [TensorPass SDK](https://github.com/tensorpass/aiconnect). The wallet is initialized on demand. The page holds no provider API key. The public build leaves the site key unset, so the SDK may log a warning when connecting. The demo uses the wallet path and disables free answers. For your own registered domain, set `VITE_TENSORPASS_SITE_KEY` to its public site key before building. Never put a provider credential in a Vite variable.

## What the model can do

| Tool | When available | What it returns or changes |
| --- | --- | --- |
| `measure_impact` | Every run | Totals, request-weighted rates, peak time, latest p95 and two half-window summaries |
| `read_events` | Local mode or explicit event sharing | Up to 20 latest recorded events through the cutoff |
| `save_handoff` | Draft requests only | Saves one reviewed brief in the tab. No external write or notification |

[The controller](src/main.ts) takes a snapshot of the visible rows, pauses playback and locks the timeline during the request. [The tool source](src/connect.ts) receives that snapshot. It validates arguments, requires evidence reads before review and checks that the saved fields match the approved text. A decision is single-use within a run. A new run has fresh approval memory.

The SDK checks model requests and responses with `createChatGuard`. [A separate text check](src/review.ts) flags unrecognized percentages, times and common causal wording in a draft. It can miss a paraphrase or a correct figure attached to the wrong event. A human reviews the actual text. The approval window lasts two minutes and the whole run has a three-minute limit.

## Data and limits

- The expected [CSV header](public/checkout.csv) is `time,requests,errors,p95_ms,event`. Use 2–1,440 consecutive minutes within one UTC day, with HH:MM times and integer counts. Supply a positive request count, failures no higher than requests and a nonnegative p95. Quote events containing commas and double any internal quotes. Each event fits on one line of up to 180 characters. Files are limited to 512,000 bytes.
- The rate is total errors divided by total requests. P95 is the supplied minute value. Relay never averages percentiles or infers unique users. The second half takes the extra minute in odd-length windows.
- Imports, saved handoffs and notes use browser session storage. Export before closing. **Help → Clear tab data** removes Relay's stored workspace. Browser storage is readable by scripts on the same origin. Use scrubbed data, especially on shared hosting.
- Wallet mode sends the question and tool results to the provider. Event text starts off. Notes and filenames are excluded from tools. Text you type in a question is still sent. Use approved data and providers.
- The cutoff limits the evidence offered through tools. The page has the full series. Real multi-user deployments need server-side access control, scoped queries and durable write deduplication.

## Run and verify

Use Node.js 26 and npm.

```sh
npm ci
npm run dev
```

```sh
npx playwright install chromium --only-shell
npm run check
```

[Core tests](tests/core.test.ts) exercise parsing, calculations, the SDK loop, guards, refusal, cancellation and repeated calls. [Browser tests](tests/relay.spec.ts) run the production build at four viewport widths. The connected path uses an injected wallet protocol fixture. To check an already deployed build, set `RELAY_URL` to its full URL with a trailing slash and run `npm run e2e`.

For a real-model check, start Ollama with a local tool-capable model installed. Run `node --import tsx tests/ollama.ts`. The [optional adapter](tests/ollama.ts) defaults to `qwen3:4b-instruct-2507-q4_K_M` and accepts `RELAY_MODEL`. It uses the SDK with synthetic data, auto-approves an in-memory test write and checks the peak time. This exercises the model independently of the wallet extension.

## Publish

`npm run build` creates a static `dist/` directory with relative URLs. Serve its contents at the root of a static host or a subpath. This repository uses the root of the `gh-pages` branch. Include the notices in `public/` and copy `dist/.vite/license.md` to `third-party-licenses.md` when preparing the release.

