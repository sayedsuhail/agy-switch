import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The window's server, run for real in its own process the way the Start menu
 * starts it, with a HOME of its own and no browser.
 */
const home = mkdtempSync(join(tmpdir(), "agy-switch-ui-"));
mkdirSync(join(home, ".agy-switch"), { recursive: true });
writeFileSync(join(home, ".agy-switch/accounts.json"), JSON.stringify({ version: 1, accounts: [] }));
const port = 47_000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const server = Bun.spawn([process.execPath, join(import.meta.dir, "../bin/agy-switch.js"), "ui", "--background", "--port", String(port)], {
  env: { ...process.env, HOME: home, AGY_SWITCH_NO_OPEN: "1" },
  stdout: "ignore",
  stderr: "ignore",
});
afterAll(() => server.kill());

async function ready() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${base}/api/hello`)).ok) return;
    } catch {
      /* not listening yet */
    }
    await Bun.sleep(100);
  }
  throw new Error("The window's server didn't start.");
}

test("serves the page, says it's agy-switch, and refuses commands without the page's token", async () => {
  await ready();
  expect(await (await fetch(`${base}/api/hello`)).json()).toEqual({ app: "agy-switch" });
  const page = await (await fetch(`${base}/`)).text();
  const token = /const TOKEN = "([0-9a-f]+)"/.exec(page)?.[1];
  expect(token).toHaveLength(48);
  expect((await fetch(`${base}/api/state`)).status).toBe(403);
  const state = await fetch(`${base}/api/state`, { headers: { "x-agy-token": token! } });
  expect(await state.json()).toEqual([]);
  // A request naming another host is refused, so a web page can't reach it through DNS.
  expect((await fetch(`${base}/api/hello`, { headers: { host: "evil.example" } })).status).toBe(403);
}, 20_000);

test("stops by itself soon after the page says goodbye", async () => {
  await ready();
  const token = /const TOKEN = "([0-9a-f]+)"/.exec(await (await fetch(`${base}/`)).text())![1];
  // A wrong token is ignored.
  await fetch(`${base}/api/bye?t=wrong`, { method: "POST" });
  await Bun.sleep(1500);
  expect(server.exitCode).toBeNull();

  const started = Date.now();
  await fetch(`${base}/api/bye?t=${token}`, { method: "POST" });
  expect(await server.exited).toBe(0);
  expect(Date.now() - started).toBeLessThan(15_000);
}, 30_000);
