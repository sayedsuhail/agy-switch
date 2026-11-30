import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";

const SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/aicode",
];

describe("import", () => {
  let home: string;
  let printed: string[];
  const t3File = () => join(home, ".t3/userdata/providers/antigravity/p1/antigravity-acp/antigravity-oauth-token");
  const agyFile = () => join(home, ".gemini/antigravity-cli/antigravity-oauth-token");
  const signIn = (path: string, refreshToken: string) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, JSON.stringify({ token: { refresh_token: refreshToken } }));
  };
  const saved = () => JSON.parse(readFileSync(join(home, ".agy-switch/accounts.json"), "utf8")).accounts as { email: string }[];

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "agy-switch-import-"));
    process.env.HOME = home;
    mkdirSync(join(home, ".agy-switch"), { recursive: true });
    // agy's sign-in client, found once: no test reads a real agy binary.
    writeFileSync(join(home, ".agy-switch/oauth-client.json"), JSON.stringify({ client_id: "cid", client_secret: "secret" }));
    printed = [];
    spyOn(console, "log").mockImplementation((line) => void printed.push(String(line)));
    spyOn(console, "error").mockImplementation((line) => void printed.push(String(line)));

    // Google, faked: rt-<key> signs in as <key>@example.com. "eve" was signed in without aicode.
    spyOn(globalThis, "fetch").mockImplementation((async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/token")) {
        const body = new URLSearchParams(String(init?.body));
        if (body.get("client_id") !== "cid") return new Response("", { status: 401 });
        const key = body.get("refresh_token")!.slice("rt-".length);
        const scope = (key === "eve" ? SCOPES.slice(0, 2) : SCOPES).join(" ");
        return Response.json({ access_token: `at-${key}`, expires_in: 3600, scope });
      }
      if (url.endsWith("/userinfo")) {
        const key = new Headers(init?.headers).get("Authorization")!.slice("Bearer at-".length);
        return Response.json({ id: `id-${key}`, email: `${key}@example.com`, name: key });
      }
      throw new Error(`unexpected request to ${url}`);
    }) as typeof fetch);
  });

  afterEach(() => {
    mock.restore();
    process.exitCode = 0;
  });

  test("saves the account T3 Code is signed in with, and skips one that can't run agents", async () => {
    signIn(t3File(), "rt-dan");
    signIn(agyFile(), "rt-eve");
    await main(["import", "--json"]);
    expect(process.exitCode).toBe(0);
    const out = JSON.parse(printed[0]);
    expect(out.imported).toEqual([{ email: "dan@example.com", replaced: false }]);
    expect(out.failed[0]).toContain("eve@example.com can't run agents");
    expect(saved().map((a) => a.email)).toEqual(["dan@example.com"]);
  });

  test("an account already saved isn't an error, and importing again changes nothing", async () => {
    signIn(t3File(), "rt-dan");
    await main(["import", "--json"]);
    printed = [];
    await main(["import", "--json"]);
    expect(process.exitCode).toBe(0);
    expect(JSON.parse(printed.at(-1)!)).toEqual({ imported: [], alreadySaved: 1 });
    expect(saved()).toHaveLength(1);
  });

  test("with nothing signed in, says where to sign in", async () => {
    await main(["import", "--json"]);
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(printed[0]).error.code).toBe("no_signin");
  });
});
