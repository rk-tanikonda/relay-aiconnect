import "./styles.css";
import { checkClaims } from "./review";
import { AiConnect, GuardStop } from "@tensorpass/aiconnect";
import {
  createIcons,
  Upload,
  Wallet,
  History,
  ChevronDown,
  SkipBack,
  SkipForward,
  Pause,
  Play,
  ArrowRightToLine,
  NotebookPen,
  Plus,
  Cable,
  X,
  ArrowUp,
  ArrowRight,
  Download,
  Check,
  CircleHelp,
  Copy,
} from "lucide";
import {
  parseCsv,
  examples,
  header,
  summary,
  value,
  count,
  type Incident,
  type Metric,
} from "./incident";
import { draw, display } from "./chart";
import { investigate, fields, labels, type Brief } from "./connect";

const icons = () =>
  createIcons({
    icons: {
      Upload,
      Wallet,
      History,
      ChevronDown,
      SkipBack,
      SkipForward,
      Pause,
      Play,
      ArrowRightToLine,
      NotebookPen,
      Plus,
      Cable,
      X,
      ArrowUp,
      ArrowRight,
      Download,
      Check,
      CircleHelp,
      Copy,
    },
  });
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id);
const set = (id: string, text: string) => {
  el(id).textContent = text;
};
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const click = (id: string, f: () => void) => {
  el(id).onclick = f;
};
const modal = el<HTMLDialogElement>("modal");
const cursor = input("cursor");
const share = input("share");
interface Saved {
  id: string;
  name: string;
  at: number;
  window: string;
  source: string;
  brief: Brief;
  warnings: string[];
}
interface Note {
  id: string;
  at: number;
  text: string;
}
interface Workspace {
  imports: Incident[];
  saved: Saved[];
  notes: Note[];
  id: string;
  at: number;
}
const initial = {
  imports: [],
  saved: [],
  notes: [],
  id: examples[0].id,
  at: examples[0].start,
};
function restore(): Workspace {
  try {
    return JSON.parse(sessionStorage.getItem("relay-v1") || "null") ?? initial;
  } catch {
    return initial;
  }
}
let db = restore();
const all = () => [...db.imports, ...examples];
let incident = all().find((i) => i.id === db.id) ?? examples[0];
let at = db.at,
  metric: Metric = "rate",
  timer = 0,
  speed = 1;
let live = false,
  client: AiConnect | undefined,
  active: AbortController | undefined;
function persist() {
  db.id = incident.id;
  db.at = at;
  try {
    sessionStorage.setItem("relay-v1", JSON.stringify(db));
  } catch {
    el("storage").hidden = false;
  }
}
function open(title: string, html: string) {
  pause();
  set("title", title);
  el("body").innerHTML = html;
  icons();
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
click("close", () => modal.close());
function pause() {
  clearInterval(timer);
  timer = 0;
  el("play").innerHTML = '<i data-lucide="play"></i>';
  el("play").setAttribute("aria-label", "Play replay");
  icons();
}
function clearRun() {
  set("response", "");
  set("steps", "");
  set("status", "");
  el("trace").hidden = true;
}
function render() {
  const rows = incident.samples,
    selected = rows[at],
    visible = rows.slice(0, at + 1);
  const s = summary(visible);
  set("id", incident.id);
  set("name", incident.name);
  set(
    "source",
    examples.includes(incident) ? "Sample incident" : "Imported CSV",
  );
  set("number", String(db.saved.length));
  cursor.max = String(rows.length - 1);
  cursor.value = String(at);
  cursor.setAttribute("aria-valuetext", selected.time + " UTC");
  document.querySelectorAll<HTMLButtonElement>("[data-metric]").forEach((b) => {
    const m = b.dataset.metric as Metric;
    b.setAttribute("aria-pressed", String(m === metric));
    b.querySelector("b")!.textContent = display(value(selected, m), m);
    b.onclick = () => {
      metric = m;
      render();
    };
  });
  draw(el("plot"), rows, at, metric);
  set("clock", selected.time + " UTC");
  input("prev").disabled = at === 0;
  input("next").disabled = input("end").disabled = at === rows.length - 1;
  const log = visible.flatMap((s, i) =>
    s.event ? [{ at: i, text: s.event, note: false }] : [],
  );
  for (const n of db.notes)
    if (n.id === incident.id && n.at <= at) log.push({ ...n, note: true });
  log.sort((a, b) => b.at - a.at);
  set("eventCount", String(log.length));
  el("log").innerHTML =
    log
      .map(
        (item) =>
          '<button class="entry" data-at="' +
          item.at +
          '"><time>' +
          rows[item.at].time +
          '</time><span class="pin"></span><span>' +
          (item.note ? "<em>Note</em> " : "") +
          esc(item.text) +
          "</span></button>",
      )
      .join("") || "<p>No events in this window.</p>";
  el("log")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach((b) => (b.onclick = () => seek(Number(b.dataset.at))));
  el("evidence").innerHTML =
    '<div class="eyebrow">Evidence through ' +
    s.to +
    " UTC</div><h3>" +
    count(s.errors) +
    " <span>failed requests</span></h3><p>Out of " +
    count(s.requests) +
    " requests since " +
    s.from +
    " UTC</p><dl><dt>Window error rate</dt><dd>" +
    s.weightedErrorRate +
    "</dd><dt>Peak error rate</dt><dd>" +
    s.peakErrorRate +
    " <small>at " +
    s.peakAt +
    "</small></dd><dt>Recorded events</dt><dd>" +
    visible.filter((r) => r.event).length +
    "</dd></dl>";
  const last = db.saved
    .filter((x) => x.id === incident.id && x.at < at)
    .sort((a, b) => b.at - a.at)[0];
  if (last) {
    const delta = summary(rows.slice(last.at + 1, at + 1));
    el("evidence").insertAdjacentHTML(
      "beforeend",
      '<div class="delta"><b>Since the ' +
        rows[last.at].time +
        " handoff</b><p>" +
        count(delta.errors) +
        " more failures in " +
        count(delta.requests) +
        " requests (" +
        delta.weightedErrorRate +
        "). Latest minute at " +
        delta.currentErrorRate +
        ".</p></div>",
    );
  }
  set("mode", live ? "AI Wallet" : "Local rules");
  el("live").hidden = !live;
  el("run").innerHTML =
    (live ? "Draft with AI" : "Prepare handoff") +
    '<i data-lucide="arrow-right"></i>';
  set(
    "hint",
    live
      ? "Sends window metrics and your question to your provider. Check the draft before saving."
      : "Uses local rules. Review before saving or connect your AI for custom analysis.",
  );
  el("wallet").querySelector("span")!.textContent = live
    ? "AI connected"
    : "Connect AI";
  icons();
}
function seek(i: number, playing = false) {
  if (!playing) pause();
  at = Math.max(0, Math.min(incident.samples.length - 1, i));
  clearRun();
  render();
  persist();
}
function select(item: Incident, index = item.start) {
  input("question").value = "";
  incident = item;
  share.checked = false;
  modal.close();
  seek(index);
}
cursor.oninput = () => seek(Number(cursor.value));
click("prev", () => seek(at - 1));
click("next", () => seek(at + 1));
click("end", () => seek(incident.samples.length - 1));
function play() {
  if (timer) return pause();
  if (at === incident.samples.length - 1) seek(0);
  el("play").innerHTML = '<i data-lucide="pause"></i>';
  el("play").setAttribute("aria-label", "Pause replay");
  icons();
  timer = window.setInterval(() => {
    seek(at + 1, true);
    if (at === incident.samples.length - 1) pause();
  }, 1000 / speed);
}
click("play", play);
click("speed", () => {
  speed = speed === 4 ? 1 : speed * 2;
  set("speed", speed + "×");
  if (timer) {
    pause();
    play();
  }
});
click("switch", () => {
  open(
    "Choose an incident",
    all()
      .map(
        (v, i) =>
          '<button class="choice" data-i="' +
          i +
          '"><small>' +
          v.id +
          "</small>" +
          esc(v.name) +
          (incident === v ? '<i data-lucide="check"></i>' : "") +
          "</button>",
      )
      .join(""),
  );
  el("body")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach((b) => (b.onclick = () => select(all()[Number(b.dataset.i)])));
});
click("note", () => {
  open(
    "Note at " + incident.samples[at].time + " UTC",
    '<form id="annotate"><textarea aria-label="Note" placeholder="What did you observe?" required maxlength="400" rows="4"></textarea><p>Notes stay in this tab and are excluded from AI requests.</p><button class="primary">Add to log</button></form>',
  );
  el("annotate").onsubmit = (e) => {
    e.preventDefault();
    const text = el("annotate").querySelector("textarea")!.value.trim();
    if (!text) return;
    db.notes.unshift({ id: incident.id, at, text });
    modal.close();
    persist();
    render();
  };
});
click("import", () => {
  open(
    "Import a minute series",
    "<p>One row per minute from the same UTC day. Use 2–1,440 rows and a positive request count. Keep the last column empty if there is no event.</p><pre>" +
      header +
      '\n09:00,510,3,220,Deploy started\n09:01,540,8,285,</pre><p>Files stay in this tab. Only share data you have permission to use.</p><a href="./checkout.csv" download>Download example CSV</a><input id="file" aria-label="Choose CSV" type="file" accept=".csv,text/csv"><p role="alert" id="error"></p>',
  );
  input("file").onchange = async () => {
    const file = input("file").files?.[0];
    if (!file) return;
    try {
      if (file.size > 512000) throw Error("Choose a CSV smaller than 500 KB.");
      const samples = parseCsv(await file.text());
      if (
        !modal.open ||
        !document.getElementById("file") ||
        input("file").files?.[0] !== file
      )
        return;
      const item = {
        id: "CSV-" + (db.imports.length + 1),
        name:
          file.name.replace(/\.csv$/i, "").slice(0, 80) || "Imported series",
        samples,
        start: samples.length - 1,
      };
      db.imports.unshift(item);
      select(item);
    } catch (err) {
      set("error", (err as Error).message);
      input("file").value = "";
    }
  };
});
click("help", () => {
  open(
    "How Relay works",
    '<h3>Replay the incident</h3><p>Choose a sample or import a CSV. Drag the chart or select an event to move the cutoff. The shaded area is still ahead. Rates use total failures divided by total requests.</p><h3>Review the handoff</h3><p>Local rules use AI Connect’s tool loop without a model. AI Wallet uses your own provider. Both require approval to save. Open Tool activity to inspect each result.</p><h3>Keep or clear your work</h3><p>This tab holds your data through reloads. Export handoffs before closing it. Clearing removes imports, notes and saved handoffs.</p><button id="clear">Clear tab data</button>',
  );
  click("clear", () => {
    open(
      "Clear this tab?",
      '<p>This removes all imports, notes and handoffs in Relay.</p><button id="reset">Clear all tab data</button>',
    );
    click("reset", () => {
      sessionStorage.removeItem("relay-v1");
      location.reload();
    });
  });
});
function showBrief(brief: Brief) {
  return fields
    .map((k) => "<h3>" + labels[k] + "</h3><p>" + esc(brief[k]) + "</p>")
    .join("");
}
function savedView(s: Saved) {
  const content = [
    s.name + " · " + s.id,
    s.window + " UTC · " + s.source,
    ...(s.warnings || []),
    ...fields.map((k) => labels[k] + "\n" + s.brief[k]),
  ].join("\n\n");
  open(
    "Saved handoff",
    "<strong>" +
      esc(s.name) +
      "</strong><p>" +
      s.window +
      " UTC · " +
      esc(s.source) +
      "</p>" +
      warningBlock(s.warnings || []) +
      showBrief(s.brief) +
      '<div class="row"><button id="copy"><i data-lucide="copy"></i>Copy</button><button id="export"><i data-lucide="download"></i>Export text</button><button id="jump">Replay</button></div><p id="feedback"></p>',
  );
  click("copy", async () => {
    try {
      await navigator.clipboard.writeText(content);
      set("feedback", "Copied.");
    } catch {
      set("feedback", "Clipboard unavailable. Use Export text.");
    }
  });
  click("export", () => {
    const a = document.createElement("a");
    a.download = s.id + "-handoff.txt";
    a.href = URL.createObjectURL(new Blob([content], { type: "text/plain" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  });
  click("jump", () =>
    select(
      all().find((i) => i.id === s.id)!,
      s.at,
    ),
  );
}
click("history", () => {
  open(
    "Saved handoffs",
    db.saved
      .map(
        (s, i) =>
          '<button class="choice" data-i="' +
          i +
          '"><small>' +
          s.window +
          " UTC</small>" +
          esc(s.name) +
          "</button>",
      )
      .join("") ||
      "<p>Prepare a handoff and approve it to keep a copy here.</p>",
  );
  el("body")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach(
      (b) => (b.onclick = () => savedView(db.saved[Number(b.dataset.i)])),
    );
});
function wallet() {
  open(
    "Connect AI Wallet",
    '<p>Use your own AI account through TensorPass AI Connect. Your provider may charge for usage. Questions and aggregate metrics go to your provider. Event text is optional. Notes and file names stay here.</p><p id="connection"></p><button id="connect" class="primary">Connect wallet</button><p><a target="_blank" rel="noopener" href="https://github.com/tensorpass/aiconnect#try-it-in-one-minute">Get AI Wallet ↗</a></p>',
  );
  if (!client) {
    client = new AiConnect({
      siteKey: import.meta.env.VITE_TENSORPASS_SITE_KEY,
      freeAnswers: false,
    });
    client.subscribe(() => {
      if (live && client?.state.status !== "connected") {
        live = false;
        active?.abort();
        share.checked = false;
        render();
        set("status", "Wallet disconnected. Using local rules.");
      }
    });
  }
  if (live && client.state.status === "connected") {
    set("connection", "Connected to " + client.state.providerName);
    set("connect", "Disconnect wallet");
  }
  click("connect", async () => {
    const c = client!;
    const button = input("connect");
    button.disabled = true;
    try {
      if (live) {
        await c.disconnect();
        modal.close();
        return;
      }
      set("connection", "Waiting for AI Wallet…");
      await c.connect();
      const state = c.state;
      if (!button.isConnected || !modal.open) return;
      if (state.status === "connected") {
        live = true;
        modal.close();
        clearRun();
        render();
      } else
        set(
          "connection",
          state.status === "noWallet"
            ? "No wallet detected. Install the extension, then reload this page."
            : "Connection declined or interrupted. Try again.",
        );
    } catch {
      if (button.isConnected)
        set("connection", "Could not change the connection. Try again.");
    } finally {
      button.disabled = false;
    }
  });
}
click("wallet", wallet);
share.onchange = clearRun;
function warningBlock(notes: string[]) {
  return notes.length
    ? '<div class="warning">' +
        notes.map((note) => "<p>" + esc(note) + "</p>").join("") +
        "</div>"
    : "";
}
function review(brief: Brief, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const samples = incident.samples.slice(0, at + 1);
    const facts = summary(samples);
    const notes = checkClaims(brief, samples, !live || share.checked);
    const receipt =
      '<div class="receipt">' +
      count(facts.errors) +
      " / " +
      count(facts.requests) +
      " failed · " +
      facts.weightedErrorRate +
      " overall<br>Peak " +
      facts.peakErrorRate +
      " at " +
      facts.peakAt +
      " UTC</div>";
    open(
      "Review handoff",
      '<div class="eyebrow">' +
        incident.id +
        " · " +
        incident.samples[at].time +
        " UTC</div>" +
        receipt +
        warningBlock(notes) +
        showBrief(brief) +
        '<p>Saving keeps this version in your tab. Nothing is posted.</p><div class="row"><button id="decline">Decline</button><button class="primary" id="approve">Approve &amp; save</button></div>',
    );
    let accepted = false;
    const cancel = () => modal.close();
    modal.addEventListener(
      "close",
      () => {
        signal?.removeEventListener("abort", cancel);
        resolve(accepted);
      },
      { once: true },
    );
    signal?.addEventListener("abort", cancel, { once: true });
    click("decline", cancel);
    click("approve", () => {
      accepted = true;
      modal.close();
    });
    if (signal?.aborted) cancel();
  });
}
async function run(question?: string) {
  if (active) return;
  pause();
  clearRun();
  const state = client?.state;
  if (live && state?.status !== "connected") {
    wallet();
    return;
  }
  const connected = live && state?.status === "connected" ? state : undefined;
  if (question && !connected) return;
  const controller = (active = new AbortController());
  const timeout = setTimeout(() => controller.abort("timeout"), 180000);
  const samples = incident.samples.slice(0, at + 1);
  const source = connected?.providerName ?? "Local rules";
  for (const e of document.querySelectorAll<HTMLElement>(
    "header,.left,.top,#live",
  ))
    e.inert = true;
  el("run").hidden = true;
  el("stop").hidden = false;
  set("status", "Reading incident evidence…");
  let saved: Saved | undefined;
  try {
    const result = await investigate({
      session: connected?.session,
      question,
      samples,
      shareEvents: !connected || share.checked,
      signal: controller.signal,
      review,
      save: (brief) => {
        saved = {
          brief,
          warnings: checkClaims(brief, samples, !connected || share.checked),
          id: incident.id,
          name: incident.name,
          source,
          at,
          window: samples[0].time + " – " + samples.at(-1)!.time,
        };
        db.saved.unshift(saved);
        persist();
        render();
      },
      trace: (name, data) => {
        el("trace").hidden = false;
        const item = document.createElement("details"),
          label = document.createElement("summary"),
          pre = document.createElement("pre");
        label.textContent = name;
        try {
          pre.textContent = JSON.stringify(JSON.parse(data), null, 2);
        } catch {
          pre.textContent = data;
        }
        item.append(label, pre);
        el("steps").append(item);
      },
      stream: (delta) => {
        if (question) el("response").append(document.createTextNode(delta));
      },
    });
    set("response", question || !result.decided ? result.answer : "");
    set(
      "status",
      question
        ? result.hasEvidence
          ? "Answer for " + samples.at(-1)!.time + " UTC"
          : "No metrics read. Verify this answer."
        : result.decided
          ? "Handoff declined or expired."
          : "No draft returned. Try again or use local rules.",
    );
  } catch (error) {
    set("response", "");
    set(
      "status",
      controller.signal.aborted
        ? controller.signal.reason === "timeout"
          ? "Analysis timed out. Try again."
          : "Analysis stopped."
        : error instanceof GuardStop
          ? "AI Connect blocked unsafe content. Rephrase and try again."
          : "Analysis failed. Check your wallet or use local rules.",
    );
  } finally {
    clearTimeout(timeout);
    active = undefined;
    for (const e of document.querySelectorAll<HTMLElement>(
      "header,.left,.top,#live",
    ))
      e.inert = false;
    el("run").hidden = false;
    el("stop").hidden = true;
    if (saved) {
      el("status").innerHTML =
        '<button id="view"><i data-lucide="check"></i>Saved · View handoff</button>';
      click("view", () => savedView(saved!));
      icons();
    }
  }
}
click("run", () => run());
click("stop", () => active?.abort());
el("ask").onsubmit = (e) => {
  e.preventDefault();
  const q = input("question").value.trim();
  if (q) void run(q);
};
new ResizeObserver(() =>
  draw(el("plot"), incident.samples, at, metric),
).observe(el("plot"));
pause();
render();
