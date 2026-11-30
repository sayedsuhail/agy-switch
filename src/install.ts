import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { home } from "./paths.ts";

/**
 * Put the compiled agy-switch.exe where it stays, on the PATH (so an agent in
 * T3 Code can run it), and in the Start menu (so a click opens the window).
 * Windows only.
 */

const isCompiled = () => /[\\/](~BUN|\$bunfs)[\\/]/.test(Bun.main);
const installDir = () => join(process.env.LOCALAPPDATA?.trim() || join(home(), "AppData", "Local"), "agy-switch");

/** Run a PowerShell script. Values go in through the environment, never into the script text. */
function powershell(script: string, env: Record<string, string>): string {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...process.env, ...env },
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(result.stderr.trim() || `PowerShell exited with code ${result.status}.`);
  return result.stdout.trim();
}

const SHORTCUT = `[IO.Path]::Combine([Environment]::GetFolderPath('Programs'), 'agy-switch.lnk')`;

export function install(): { exe: string; addedToPath: boolean; shortcut: string } {
  if (process.platform !== "win32") throw new Error("install is for Windows. Elsewhere, link bin/agy-switch.js into a folder on your PATH.");
  if (!isCompiled()) {
    throw new Error("Build the exe first with: bun run build:win-arm64. Then run: dist\\agy-switch.exe install");
  }

  const dir = installDir();
  const exe = join(dir, "agy-switch.exe");
  mkdirSync(dir, { recursive: true });
  if (resolve(process.execPath).toLowerCase() !== resolve(exe).toLowerCase()) {
    try {
      copyFileSync(process.execPath, exe);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EBUSY" || code === "EPERM") {
        throw new Error("The installed agy-switch is running. Close its browser tab, wait half a minute, and try again.");
      }
      throw err;
    }
  }

  const added = powershell(
    `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); if ($null -eq $p) { $p = '' }
     $parts = $p.Split(';') | Where-Object { $_ -ne '' }
     if ($parts -notcontains $env:AGY_DIR) { [Environment]::SetEnvironmentVariable('Path', (($parts + $env:AGY_DIR) -join ';'), 'User'); 'added' }`,
    { AGY_DIR: dir },
  );

  // WindowStyle 7 starts it minimised, so the console it closes at once never shows.
  const shortcut = powershell(
    `$lnk = ${SHORTCUT}; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
     $s.TargetPath = $env:AGY_EXE; $s.WorkingDirectory = $env:AGY_DIR; $s.WindowStyle = 7
     $s.Description = 'Switch the Google account T3 Code and the agy CLI use'; $s.Save(); $lnk`,
    { AGY_EXE: exe, AGY_DIR: dir },
  );
  return { exe, addedToPath: added === "added", shortcut };
}

export function uninstall(): { removed: true; leftExe: string | null } {
  if (process.platform !== "win32") throw new Error("uninstall is for Windows.");
  const dir = installDir();
  powershell(
    `$lnk = ${SHORTCUT}; if (Test-Path $lnk) { Remove-Item $lnk -Force }
     $p = [Environment]::GetEnvironmentVariable('Path', 'User')
     if ($p) { [Environment]::SetEnvironmentVariable('Path', (($p.Split(';') | Where-Object { $_ -ne '' -and $_ -ne $env:AGY_DIR }) -join ';'), 'User') }`,
    { AGY_DIR: dir },
  );
  // A running exe can't delete itself on Windows.
  let leftExe: string | null = null;
  const exe = join(dir, "agy-switch.exe");
  if (existsSync(exe)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      leftExe = exe;
    }
  }
  return { removed: true, leftExe };
}
