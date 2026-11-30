import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
// Embedded, so a single compiled agy-switch.exe carries the page.
import PAGE_HTML from "./ui.html" with { type: "text" };
import { openInBrowser } from "./write.ts";

/**
 * A local web page over the same commands. Every action runs the CLI with
 * --json, so the page and the terminal can never disagree about what a
 * command does.
 */

/** How to run this same program: the compiled exe itself, or Bun with the script. */
const COMPILED = /[\\/](~BUN|\$bunfs)[\\/]/.test(Bun.main);
const SELF = COMPILED ? [process.execPath] : [process.execPath, fileURLToPath(new URL("../bin/agy-switch.js", import.meta.url))];

type Result = { ok: boolean; status: number; data: unknown };

/** Run one agy-switch command and parse its JSON. */
async function run(args: string[]): Promise<Result> {
  const proc = Bun.spawn([...SELF, ...args, "--json"], { stdout: "pipe", stderr: "pipe", env: process.env, windowsHide: true });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  await proc.exited;
  try {
    const data = JSON.parse(out.trim().split("\n").pop() ?? "");
    const failed = data && typeof data === "object" && "error" in data;
    return { ok: !failed, status: failed ? 400 : 200, data };
  } catch {
    return { ok: false, status: 500, data: { error: { code: "failed", message: err.trim() || out.trim() || "The command printed nothing." } } };
  }
}

/** An account reference the CLI could mistake for a flag is refused. */
const safeRef = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim() || value.startsWith("-") || value.length > 200) {
    throw new Error("Pick an account.");
  }
  return value;
};

/** The one sign-in in progress, if any. */
type AddJob = { state: "waiting" | "done" | "failed"; url: string | null; message: string | null; needsCode: boolean };
let addJob: AddJob | null = null;
let sendCode: ((code: string) => void) | null = null;

function startAdd(): AddJob {
  if (addJob?.state === "waiting") return addJob;
  const job: AddJob = { state: "waiting", url: null, message: null, needsCode: false };
  addJob = job;
  const proc = Bun.spawn([...SELF, "add", "--browser", "--json"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
    windowsHide: true,
  });
  sendCode = (code) => {
    proc.stdin.write(`${code.replace(/[\r\n]/g, "")}\n`);
    void proc.stdin.flush();
    job.needsCode = false;
  };
  void (async () => {
    // The sign-in link is on stderr, on its own line, once the harness has started.
    const reading = (async () => {
      let text = "";
      for await (const chunk of proc.stderr) {
        text += new TextDecoder().decode(chunk);
        job.url ??= /https?:\/\/\S+/.exec(text)?.[0] ?? null;
        // The agy CLI's sign-in ends on a code Google shows, which the page asks for.
        if (text.includes("paste it here") && job.state === "waiting") job.needsCode = true;
      }
    })();
    const out = await new Response(proc.stdout).text();
    await Promise.all([reading, proc.exited]);
    sendCode = null;
    job.needsCode = false;
    try {
      const data = JSON.parse(out.trim().split("\n").pop() ?? "");
      if (data.error) {
        job.state = "failed";
        job.message = data.error.message;
      } else {
        job.state = "done";
        job.message = `${data.added} was ${data.replaced ? "updated" : "added"}.`;
      }
    } catch {
      job.state = "failed";
      job.message = "Sign-in ended without a result.";
    }
  })();
  return job;
}

/** The port the window uses, so a second launch finds the first. */
export const DEFAULT_PORT = 4747;

/** With background on: how long after the last sign of an open page it stops. */
const IDLE_EXIT_MS = 150_000;
/** And how long a closed page's tab has to reload before it stops. */
const AFTER_CLOSE_MS = 8_000;

/** Is agy-switch's window already running on this port? */
async function running(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/hello`, { signal: AbortSignal.timeout(1500) });
    return res.ok && ((await res.json()) as { app?: string }).app === "agy-switch";
  } catch {
    return false;
  }
}

/**
 * What a double-click does: show the window that's already open, or start one
 * hidden and let this console close. The hidden one stops on its own once the
 * page is closed.
 */
export async function launchApp(): Promise<void> {
  if (await running(DEFAULT_PORT)) {
    if (!process.env.AGY_SWITCH_NO_OPEN) openInBrowser(`http://127.0.0.1:${DEFAULT_PORT}`);
    return;
  }
  const child = Bun.spawn([...SELF, "ui", "--background"], {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
    detached: true,
    env: process.env,
  });
  child.unref();
}

export async function startUi(opts: { port?: number; open?: boolean; background?: boolean } = {}): Promise<void> {
  const token = randomBytes(24).toString("hex");
  // A text import is a string at run time; Bun's types call every .html import an HTML bundle.
  const html = (PAGE_HTML as unknown as string).replace("__TOKEN__", token);
  let lastSeen = Date.now();

  const handler = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    // Only this machine's own name may reach it: a web page can't be tricked into talking to it by DNS.
    const host = req.headers.get("host") ?? "";
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return new Response("Forbidden", { status: 403 });

    if (url.pathname === "/") {
      lastSeen = Date.now();
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    // Says only that this is agy-switch, so a second launch reuses this one.
    if (url.pathname === "/api/hello") return Response.json({ app: "agy-switch" });
    // The page's goodbye comes as a beacon, which can't carry a header.
    if (url.pathname === "/api/bye" && req.method === "POST" && url.searchParams.get("t") === token) {
      lastSeen = Math.min(lastSeen, Date.now() - IDLE_EXIT_MS + AFTER_CLOSE_MS);
      return new Response(null, { status: 204 });
    }
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    if (req.headers.get("x-agy-token") !== token) return new Response("Forbidden", { status: 403 });
    lastSeen = Date.now();

    const json = (r: Result) => Response.json(r.data, { status: r.status });
    try {
      const body = req.method === "POST" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
      switch (`${req.method} ${url.pathname}`) {
        case "POST /api/ping":
          return new Response(null, { status: 204 });
        case "GET /api/state":
          return json(await run(["list"]));
        case "GET /api/current":
          return json(await run(["current"]));
        case "GET /api/doctor":
          return Response.json((await run(["doctor"])).data);
        case "GET /api/quota":
          return json(await run(["quota", safeRef(url.searchParams.get("account"))]));
        case "POST /api/switch": {
          const target = body.target === "t3" || body.target === "agy" ? body.target : "both";
          return json(await run(["switch", safeRef(body.account), "--target", target]));
        }
        case "POST /api/remove":
          return json(await run(["remove", safeRef(body.account)]));
        case "POST /api/add":
          return Response.json(startAdd());
        case "POST /api/add/code": {
          if (typeof body.code !== "string" || !body.code.trim() || !sendCode) throw new Error("No sign-in is waiting for a code.");
          sendCode(body.code.trim());
          return Response.json({ ok: true });
        }
        case "POST /api/import":
          return json(await run(["import"]));
        case "GET /api/add":
          return Response.json(addJob ?? { state: "idle", url: null, message: null, needsCode: false });
        default:
          return new Response("Not found", { status: 404 });
      }
    } catch (err) {
      return Response.json({ error: { code: "usage", message: (err as Error).message } }, { status: 400 });
    }
  };

  const serve = (port: number) => Bun.serve({ hostname: "127.0.0.1", port, fetch: handler });
  let server: ReturnType<typeof serve>;
  try {
    server = serve(opts.port ?? DEFAULT_PORT);
  } catch (err) {
    // Something else has the port: in the background, any free one will do.
    if (!opts.background || opts.port !== undefined) throw err;
    server = serve(0);
  }

  const address = `http://127.0.0.1:${server.port}`;
  if (opts.background) {
    // Stop once no page has been open for a while, so nothing stays in memory. Never mid sign-in.
    setInterval(() => {
      if (Date.now() - lastSeen > IDLE_EXIT_MS && addJob?.state !== "waiting") process.exit(0);
    }, 2_000);
  } else {
    console.log(`agy-switch is running at ${address}\nPress Ctrl+C to stop.`);
  }
  // AGY_SWITCH_NO_OPEN keeps the browser closed, for tests.
  if (opts.open !== false && !process.env.AGY_SWITCH_NO_OPEN) openInBrowser(address);
}
