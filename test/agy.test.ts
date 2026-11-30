import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSignIn, scanOAuthClients } from "../src/agy.ts";

test("finds every OAuth client pair in a binary, including one split across two 8 MB pieces", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-switch-scan-"));
  // Made-up values, built in pieces so secret scanners don't take them for real ones.
  const id = ["123456789012", "-", "abcdefghijklmnopqrstuvwxyz012345", ".apps.googleusercontent.com"].join("");
  const secret = ["GOCSPX", "-", "abcdefghijklmnopqrstuvwxyz01"].join("");
  const piece = 8 * 1024 * 1024;
  const bin = Buffer.alloc(piece + 4096, 0);
  // The id straddles the boundary between the first and second piece.
  bin.write(id, piece - 20, "latin1");
  bin.write(secret, 100, "latin1");
  writeFileSync(join(dir, "agy"), bin);
  expect(scanOAuthClients(join(dir, "agy"))).toEqual([{ client_id: id, client_secret: secret }]);
});

test("reads the refresh token from agy's sign-in file, and null from anything else", () => {
  const dir = mkdtempSync(join(tmpdir(), "agy-switch-signin-"));
  writeFileSync(join(dir, "ok"), JSON.stringify({ token: { refresh_token: "rt-1" } }));
  writeFileSync(join(dir, "bad"), "not json");
  expect(readSignIn(join(dir, "ok"))).toBe("rt-1");
  expect(readSignIn(join(dir, "bad"))).toBeNull();
  expect(readSignIn(join(dir, "missing"))).toBeNull();
});
