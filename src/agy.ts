import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { identify, type LoginResult } from "./login.ts";
import { home, oauthClientPath, storeDir, t3AgyTokenPath } from "./paths.ts";

/**
 * Sign-in through the agy CLI itself (`agy acp --login`), which is what T3 Code
 * runs on Windows. Tokens it makes belong to agy's OAuth client, so T3 Code and
 * the agy CLI can renew them after a switch.
 */

const TOKEN_URI = "https://oauth2.googleapis.com/token";
const EXE = process.platform === "win32" ? "agy.exe" : "agy";

/** The agy CLI: AGY_SWITCH_AGY, the installer's folder, then PATH. */
export function agyBinary(): string | null {
  const override = process.env.AGY_SWITCH_AGY?.trim();
  if (override) return existsSync(override) ? override : null;

  const installed =
    process.platform === "win32"
      ? join(process.env.LOCALAPPDATA?.trim() || join(home(), "AppData", "Local"), "agy", "bin", EXE)
      : join(home(), ".local", "bin", EXE);
  if (existsSync(installed)) return installed;

  for (const dir of (process.env.PATH ?? process.env.Path ?? "").split(delimiter)) {
    if (dir && existsSync(join(dir, EXE))) return join(dir, EXE);
  }
  return null;
}

type OAuthClient = { client_id: string; client_secret: string };

/**
 * The OAuth client IDs and secrets inside the agy binary. Google treats a desktop
 * app's secret as public. Read in 8 MB pieces, so the 200+ MB binary never sits
 * in memory whole.
 */
export function scanOAuthClients(binary: string): OAuthClient[] {
  const ids = new Set<string>();
  const secrets = new Set<string>();
  const fd = openSync(binary, "r");
  try {
    const size = 8 * 1024 * 1024;
    const overlap = 256;
    const buf = Buffer.alloc(size + overlap);
    let carry = 0;
    for (;;) {
      const n = readSync(fd, buf, carry, size, null);
      if (n <= 0) break;
      const total = carry + n;
      const text = buf.toString("latin1", 0, total);
      for (const m of text.matchAll(/\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/g)) ids.add(m[0]);
      for (const m of text.matchAll(/GOCSPX-[A-Za-z0-9_-]{28}/g)) secrets.add(m[0]);
      // Keep the end, so a match split between two pieces is still found.
      carry = Math.min(overlap, total);
      buf.copy(buf, 0, total - carry, total);
    }
  } finally {
    closeSync(fd);
  }
  return [...ids].flatMap((client_id) => [...secrets].map((client_secret) => ({ client_id, client_secret })));
}

function readCachedClient(): OAuthClient | null {
  try {
    const c = JSON.parse(readFileSync(oauthClientPath(), "utf8")) as Partial<OAuthClient>;
    return c.client_id && c.client_secret ? { client_id: c.client_id, client_secret: c.client_secret } : null;
  } catch {
    return null;
  }
}

function cacheClient(client: OAuthClient): void {
  mkdirSync(storeDir(), { recursive: true, mode: 0o700 });
  writeFileSync(oauthClientPath(), JSON.stringify(client, null, 2), { mode: 0o600 });
}

/** Ask Google whether this client can renew the refresh token. */
async function accepts(client: OAuthClient, refreshToken: string): Promise<boolean> {
  try {
    const res = await fetch(TOKEN_URI, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...client, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    return res.ok;
  } catch {
    throw new Error("Couldn't reach Google. Check your internet connection.");
  }
}

/**
 * The OAuth client a refresh token from agy belongs to: the one saved last
 * time, or else the pair in the agy binary that Google accepts.
 */
export async function clientFor(refreshToken: string): Promise<OAuthClient> {
  const cached = readCachedClient();
  if (cached && (await accepts(cached, refreshToken))) return cached;

  const binary = agyBinary();
  if (!binary) throw new Error("Couldn't find the agy CLI. Install it, or set AGY_SWITCH_AGY to agy's path.");
  for (const client of scanOAuthClients(binary)) {
    if (client.client_id === cached?.client_id && client.client_secret === cached.client_secret) continue;
    if (await accepts(client, refreshToken)) {
      cacheClient(client);
      return client;
    }
  }
  throw new Error("Google didn't accept this sign-in with any of agy's sign-in clients. Sign in again with: agy-switch add");
}

/** A saved-account record for a refresh token that agy made. */
export async function signInFromRefreshToken(refreshToken: string): Promise<LoginResult> {
  const client = await clientFor(refreshToken);
  const acpToken = { ...client, refresh_token: refreshToken, token_uri: TOKEN_URI, scopes: [] as string[] };
  const who = await identify(acpToken);
  return { acpToken: { ...acpToken, scopes: who.grantedScopes }, ...who };
}

/**
 * Sign in with `agy acp --login` in a temporary profile. agy prints a Google
 * link; Google then shows a code, which `code()` returns and agy exchanges.
 */
export async function loginWithAgy(opts: {
  onUrl: (url: string) => void;
  code: () => Promise<string>;
  timeoutMs?: number;
}): Promise<LoginResult> {
  const binary = agyBinary();
  if (!binary) {
    throw new Error("Can't sign in: the agy CLI isn't installed. Install it from https://antigravity.google/docs/cli/install, or set AGY_SWITCH_AGY to agy's path.");
  }
  const timeoutMs = opts.timeoutMs ?? 5 * 60_000;
  const profile = mkdtempSync(join(tmpdir(), "agy-switch-login-"));
  const agyDir = join(profile, "antigravity-acp");
  // SSH_CONNECTION makes agy keep the sign-in in this profile's file, not the keychain, as T3 Code has it do.
  const child = spawn(binary, ["acp", "--login", "--gemini-dir", profile, "--app-data-dir", "antigravity-acp"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, SSH_CONNECTION: process.env.SSH_CONNECTION || "127.0.0.1 0 127.0.0.1 0", BROWSER: "none" },
    windowsHide: true,
  });

  const timers: ReturnType<typeof setTimeout>[] = [];
  try {
    const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
    let output = "";
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("agy didn't start the sign-in within 30 seconds.")), 30_000);
      const read = (chunk: Buffer) => {
        output += chunk.toString();
        const found = /https:\/\/accounts\.google\.com\/\S+/.exec(output)?.[0];
        if (found) {
          clearTimeout(timer);
          resolve(found);
        }
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      void exited.then(() => {
        clearTimeout(timer);
        reject(new Error(`agy stopped before showing a sign-in link. ${output.trim().slice(-300)}`));
      });
    });
    opts.onUrl(url);

    const code = await Promise.race([
      opts.code(),
      new Promise<never>((_, reject) => {
        timers.push(setTimeout(() => reject(new Error(`Sign-in timed out after ${Math.round(timeoutMs / 1000)} seconds. Nothing was saved.`)), timeoutMs));
      }),
    ]);
    if (!code.trim()) throw new Error("No code was given. Nothing was saved.");
    // Then end of input: agy asks again after a wrong code, and this way it stops instead of waiting.
    child.stdin.end(`${code.trim()}\n`);

    const status = await Promise.race([exited, new Promise<"slow">((r) => timers.push(setTimeout(() => r("slow"), 60_000)))]);
    const token = readSignIn(t3AgyTokenPath(agyDir));
    if (!token) {
      const why = status === "slow" ? "agy didn't finish within a minute" : `agy exited with code ${status}`;
      throw new Error(`The sign-in didn't complete: ${why}. Check that you pasted the whole code. Nothing was saved. ${output.trim().split("\n").pop() ?? ""}`);
    }
    return await signInFromRefreshToken(token);
  } finally {
    for (const t of timers) clearTimeout(t);
    if (child.exitCode === null) {
      if (process.platform === "win32" && child.pid) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
      else child.kill();
    }
    // No temporary profile left holding a credential.
    for (let i = 0; i < 10; i++) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      }
    }
  }
}

/** The refresh token in one of agy's sign-in files, or null. */
export function readSignIn(path: string): string | null {
  try {
    return (JSON.parse(readFileSync(path, "utf8")) as { token?: { refresh_token?: string } }).token?.refresh_token || null;
  } catch {
    return null;
  }
}
