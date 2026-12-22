import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
async function start(page: Page) {
  await page.goto("./");
  await expect(page.locator("#name")).toHaveText("Checkout timeouts");
}
test("desktop handoff, decline, approve and export persisted data", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await start(page);
  await page.locator("#run").click();
  await expect(page.locator("dialog")).toContainText(
    "Rollback to v2.17 started",
  );
  await page.locator("#decline").click();
  await expect(page.locator("#status")).toContainText("declined");
  await expect(page.locator("#number")).toHaveText("0");
  await page.locator("#run").click();
  await page.locator("#approve").click();
  await expect(page.locator("#view")).toBeVisible();
  await page.locator("#trace summary").first().click();
  await expect(page.locator("#steps")).toContainText("save_handoff");
  await page.reload();
  await page.locator("#history").click();
  await page.locator(".choice").click();
  const download = page.waitForEvent("download");
  await page.locator("#export").click();
  const text = await readFile(await (await download).path(), "utf8");
  expect(text).toContain("14:36 UTC");
  expect(text).not.toContain("14:42");
  expect(errors).toEqual([]);
});
test("timeline playback, cutoff and incident isolation", async ({ page }) => {
  await start(page);
  await page.locator("#cursor").press("ArrowLeft");
  await expect(page.locator("#clock")).toHaveText("14:35 UTC");
  await expect(page.locator("#log")).not.toContainText("Rollback");
  await page.locator("#play").click();
  await expect(page.locator("#clock")).toHaveText("14:36 UTC");
  await page.locator("#play").click();
  await page.locator("#note").click();
  await page.locator("textarea").fill("Check replica capacity");
  await page.getByText("Add to log").click();
  await expect(page.locator("#log")).toContainText("Check replica capacity");
  await page.locator("#switch").click();
  await page.getByText("Search index lag").click();
  await expect(page.locator("#log")).not.toContainText("replica");
  await page.locator("#end").click();
  await expect(page.locator("#clock")).toHaveText("09:30 UTC");
  await page.locator('[data-metric="p95"]').click();
  await expect(page.locator('[data-metric="p95"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
test("invalid CSV then valid upload, escaped event, reset", async ({
  page,
}) => {
  await start(page);
  await page.locator("#import").click();
  const upload = (data: string) =>
    page
      .locator("#file")
      .setInputFiles({
        name: "orders.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(data),
      });
  await upload("oops");
  await expect(page.locator("#error")).toContainText("header");
  await upload(
    "time,requests,errors,p95_ms,event\n12:01,50,1,100,ok\n12:02,150,9,350,<img src=x>",
  );
  await expect(page.locator("#evidence")).toContainText("5%");
  await expect(page.locator("#log img")).toHaveCount(0);
  await page.locator("#help").click();
  await page.locator("#clear").click();
  await page.locator("#reset").click();
  await expect(page.locator("#name")).toHaveText("Checkout timeouts");
});
for (const width of [320, 390, 768, 1280]) {
  test("responsive layout " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await start(page);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (process.env.RELAY_CAPTURE)
      await page.screenshot({
        path: process.env.RELAY_CAPTURE + "/" + width + ".png",
        fullPage: true,
      });
    await page.locator("#run").click();
    await page.locator("#approve").click();
    await expect(page.locator("#view")).toBeVisible();
  });
}
test("missing extension leaves local workflow available", async ({ page }) => {
  await start(page);
  await page.locator("#wallet").click();
  await page.locator("#connect").click();
  await expect(page.locator("#connection")).toContainText("No wallet", {
    timeout: 15000,
  });
  await page.keyboard.press("Escape");
  await expect(page.locator("#run")).toBeEnabled();
});
async function wallet(page: Page) {
  await page.addInitScript(() => {
    let connected = false;
    const call = (name: string, args = {}) => ({
      name,
      id: crypto.randomUUID(),
      arguments: args,
    });
    Object.assign(window, {
      aiwallet: {
        isAIWallet: true,
        host: "extension",
        onLink: () => () => {},
        async request(
          method: string,
          params: any,
          emit: (e: unknown) => void,
          signal: AbortSignal,
        ) {
          if (method === "connect") connected = true;
          if (method === "disconnect") connected = false;
          if (method !== "chat")
            return connected
              ? {
                  connected: true,
                  providerName: "Test Wallet",
                  model: "fixture",
                }
              : { connected: false };
          const writing = params.tools?.some(
            (t: any) => t.name === "save_handoff",
          );
          const results = params.messages.filter((m: any) => m.role === "tool");
          if (JSON.stringify(params.messages).includes("WAIT_FOR_STOP"))
            return new Promise((_, reject) =>
              signal.addEventListener("abort", () => reject(signal.reason)),
            );
          if (JSON.stringify(params.messages).includes("Rollback to v2.17"))
            throw Error("Event text leaked");
          const toolCalls = !results.length
            ? [call("measure_impact")]
            : writing && results.length === 1
              ? [
                  call("save_handoff", {
                    impact: "Observed failures",
                    context: "Rates increased",
                    next: "Check capacity",
                  }),
                ]
              : undefined;
          const content = toolCalls ? "" : "Peak observed at 14:27.";
          if (content) emit({ kind: "text", delta: content });
          return {
            model: "fixture",
            message: { role: "assistant", content, toolCalls },
            finishReason: toolCalls ? "toolCalls" : "stop",
          };
        },
      },
    });
  });
  await start(page);
  await page.locator("#wallet").click();
  await page.locator("#connect").click();
  await expect(page.locator("#mode")).toHaveText("AI Wallet");
}
test("wallet protocol connects, reads, answers, approves and disconnects", async ({
  page,
}) => {
  await wallet(page);
  await page.locator("#question").fill("When did errors peak?");
  await page.locator("#question").press("Enter");
  await expect(page.locator("#response")).toHaveText("Peak observed at 14:27.");
  await page.locator("#run").click();
  await expect(page.locator("dialog")).toContainText("Check capacity");
  await page.locator("#approve").click();
  await expect(page.locator("#view")).toBeVisible();
  await page.locator("#wallet").click();
  await page.locator("#connect").click();
  await expect(page.locator("#mode")).toHaveText("Local rules");
});
test("cancel a stalled wallet request", async ({ page }) => {
  await wallet(page);
  await page.locator("#question").fill("WAIT_FOR_STOP");
  await page.locator("#question").press("Enter");
  await page.locator("#stop").click();
  await expect(page.locator("#status")).toHaveText("Analysis stopped.");
  await expect(page.locator("#run")).toBeEnabled();
});
test("compare subsequent evidence against the nearest saved cutoff", async ({
  page,
}) => {
  await start(page);
  await page.locator("#run").click();
  await page.locator("#approve").click();
  await page.locator("#end").click();
  await expect(page.locator(".delta")).toContainText(
    "788 more failures in 55,576 requests (1.42%)",
  );
  await page.locator("#cursor").press("Home");
  await expect(page.locator(".delta")).toHaveCount(0);
});
