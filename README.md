<img src="assets/icon.svg" width="64" height="64" alt="">

# agy-switch

Switch the Google Antigravity account that T3 Code and the `agy` CLI use, with
one command. T3 Code runs Gemini through the agy CLI, with a sign-in of its own.
You can run it yourself or let an AI agent drive it.

Switching by hand means signing in again in a browser and copying token files
between folders. agy-switch keeps your accounts, reads their quota from Google,
and switches with one command, so an agent can keep working, overnight too,
when an account runs low.

agy-switch isn't affiliated with Google or T3 Code.

This is [sayedsuhail/agy-switch](https://github.com/sayedsuhail/agy-switch), a fork of
[shahid0/agy-switch](https://github.com/shahid0/agy-switch) that adds Windows support (ARM64 and
x64), a graphical window, and an installable `agy-switch.exe`.

## Install

You need [Bun](https://bun.sh), and T3 Code with its Antigravity provider used
once.

```sh
git clone https://github.com/sayedsuhail/agy-switch.git
cd agy-switch
ln -s "$PWD/bin/agy-switch.js" ~/.local/bin/agy-switch   # or any folder on your PATH
agy-switch doctor
```

### Windows

You need T3 Code with Antigravity used once, and the [agy CLI](https://antigravity.google/docs/cli/install)
(`irm https://antigravity.google/cli/install.ps1 | iex`). On an ARM64 laptop, install T3 Code's
`arm64.exe` build so nothing runs under x64 emulation.

You also need [Bun](https://bun.sh) to build it. Build one file that needs no Bun to run, and
install it:

```powershell
git clone https://github.com/sayedsuhail/agy-switch.git
cd agy-switch
bun install
bun run build:win-arm64        # or build:win-x64 on an Intel or AMD PC
dist\agy-switch.exe install    # copies it to %LOCALAPPDATA%\agy-switch, adds it to PATH and the Start menu
```

Then open **agy-switch** from the Start menu, or run `agy-switch` with no command: the window opens in
your browser, with no console left open. It stops by itself about 10 seconds after you close the tab,
so nothing stays in memory. Opening it again while it runs shows the same window. `agy-switch help`
lists the commands, and `agy-switch uninstall` undoes `install`, keeping your saved accounts.

To run it from the source instead: `bun bin/agy-switch.js doctor`, or `bin\agy-switch.cmd`.

On Windows, `add` signs in with the agy CLI (`agy acp --login`): it opens Google's page, and after you
approve, Google shows a code to paste back. `import` saves the account T3 Code is signed in with
now, with no sign-in. The first time, agy-switch finds agy's OAuth client in the agy binary and keeps
it in `~/.agy-switch/oauth-client.json`, so quota keeps reading after the hour a sign-in lasts.
There is no keychain on Windows: the agy CLI's sign-in is the file
`%USERPROFILE%\.gemini\antigravity-cli\antigravity-oauth-token`.

Nothing keeps running after a command: a switch rewrites sign-in files and exits. Sign-ins you add
stay valid until you sign out of that account in T3 Code or agy, change its password, or revoke
access at https://myaccount.google.com/permissions. To change accounts, switch; don't log out.

#### Updating

The installed `agy-switch.exe` is a copy. It doesn't change when the code here changes, so after
every update (a `git pull`, or an edit of your own) build it and install it again:

```powershell
git pull                       # if the update comes from GitHub
bun install                    # only if package.json changed
bun test                       # check nothing broke
bun run build:win-arm64        # or build:win-x64
dist\agy-switch.exe install    # replaces the installed copy
agy-switch doctor              # check the installed copy works
```

- Close agy-switch's browser tab first and wait about 10 seconds, so it has stopped. Windows can't
  replace a program that's running, and `install` says so if it is.
- Installing again keeps your saved accounts, the PATH entry and the Start menu shortcut. Nothing
  needs signing in again.
- `AGENTS.md` and the help text are built into the exe, so an update to either reaches T3 Code's
  agent only after you install again.
- Each saved account keeps the sign-in client it was added with, so an agy update doesn't stop
  quota reading. If a newer agy signs in with a different client, `add` and `import` notice and
  find the new one in the agy binary by themselves.
- When T3 Code or the agy CLI updates, run `agy-switch doctor`. It checks that agy-switch still finds
  agy and T3 Code's sign-in.

## Quick start

```sh
agy-switch add                       # sign in with Google and save the account
agy-switch list                      # saved accounts and their quota
agy-switch pick                      # rank accounts by live quota
agy-switch switch ben@example.com    # make T3 Code and the agy CLI use this account
```

## Graphical window

```sh
agy-switch ui
```

Opens a page in your browser at `http://127.0.0.1:4747`, served only on your own
computer. It shows each account's quota as a bar, which account T3 Code and the
agy CLI use, and has buttons to switch, add and remove accounts. It runs the
same commands as the terminal. Press Ctrl+C to stop it. `--port <n>` picks
another port, and `--no-open` doesn't open the browser.

## Commands

| Command | What it does |
| :-- | :-- |
| `current` | Shows which account T3 Code and the agy CLI use now |
| `list` | Lists saved accounts, their live quota left, and which can run agents |
| `pick [--for <model>] [--all]` | Ranks accounts by live quota left. Doesn't switch |
| `quota [<account>]` | Reads live quota for one account, or all of them |
| `switch <account> [--target t3\|agy\|both]` | Makes T3 Code and the agy CLI use the account. `--target t3` or `agy` switches only one |
| `ran-out image [<account>] --resets-in <wait>` | Records that image generation ran out, which Google doesn't report. Default: the account T3 Code and the agy CLI use |
| `add [--browser] [--timeout <seconds>]` | Signs in with Google and saves the account |
| `import` | Saves the accounts T3 Code and the agy CLI are signed in with now |
| `remove <account>` | Deletes a saved account |
| `ui [--port <n>] [--no-open]` | Opens the graphical window in your browser. So does `agy-switch` with no command |
| `install` / `uninstall` | Windows: puts `agy-switch.exe` on your PATH and in the Start menu, or takes it off. Saved accounts stay |
| `doctor` | Checks your setup |
| `agent` | Prints the manual for AI agents |

`<account>` is an email, the start of one, a name, or a number from `list`. Add
`--json` to any command except `help` and `agent` for JSON output.

## Using it from an AI agent

`agy-switch agent` prints a manual written for agents, the same text as
[AGENTS.md](AGENTS.md). It covers when to switch, the JSON each command returns,
what each error code means, and what to tell the user. The short version:
switch on your own, without asking, when the account in use doesn't have the
quota for the work ahead.

```sh
agy-switch pick --for hydrogen --json   # live ranking for Hydrogen runs, best first
agy-switch switch <email> --json        # move to the best one
```

Rank by the quota your runs use: `--for hydrogen` for Hydrogen runs,
`--for argon` for Argon runs, `--for image` for image generation, `--for claude`
for Claude runs.

A switch never moves a chat that's already running: it keeps its account. New
chats and new agy runs use the new one. So an agent in a T3 Code chat should
switch before it runs out, then tell you to start a new chat.

## Quota groups

Google puts models that share limits in a group, and limits each group over a
5-hour window, a weekly one, or both. `quota` shows every group with its models:

| Group | Models |
| :-- | :-- |
| Gemini Models | Gemini Flash and Gemini Pro models, Gemini 4 Hydrogen |
| Claude and GPT models | Claude Opus, Claude Sonnet, GPT-OSS |
| Gemini 4 Argon | Gemini 4 Argon |
| Image generation | Gemini 3.1 Flash Image |

Image generation uses the Gemini Models limits and has one of its own, which
Google doesn't report. So an image call can fail on quota while Gemini Models
still has quota left. When an image call fails on quota, record it with
`agy-switch ran-out image --resets-in <wait>`, then switch. `<wait>` is the time
in the error, such as 4h57m19s. Until it resets, `pick --for image` ranks that
account last.

## Signing in

`add` prints a Google sign-in link. Open it in the browser profile of the
account you want to add, and approve every permission. `--browser` opens the
link in your default browser instead.

agy-switch never sees your password and doesn't run the sign-in exchange
itself. It signs in through one of these:

- **The Antigravity server that ships with T3 Code** (`agy_acp_server.par`),
  where T3 Code installs it, as on macOS. If that file lives somewhere else, set
  `AGY_SWITCH_HARNESS` to its path.
- **The agy CLI** (`agy acp --login`) everywhere else, as on Windows. After you
  approve, Google shows a code: paste it into the terminal, or into the box in
  agy-switch's window. agy-switch looks for agy in `AGY_SWITCH_AGY`, then
  `%LOCALAPPDATA%\agy\bin` on Windows or `~/.local/bin`, then your PATH.

Already signed in to an account in T3 Code? `agy-switch import` saves it, with
no sign-in.

Sign-ins made by agy belong to agy's own OAuth client, which agy-switch needs to
renew them when it reads quota. The first time, it finds that client in the agy
binary, checks it with Google, and keeps it in `~/.agy-switch/oauth-client.json`.
Google doesn't treat a desktop app's client secret as secret.

You add each account once. Its sign-in stays valid until you sign out of that
account in T3 Code or agy, change its password, or remove access at
https://myaccount.google.com/permissions. To change accounts, switch; don't sign out.

### Why some accounts can't run agents

Google grants the `aicode` permission only when you approve it at sign-in, and
Antigravity needs it to run agents. Accounts signed in through other tools often
lack it: they show quota and models, then fail in T3 Code. `list` shows which
accounts can run agents, and `switch` refuses the ones that can't before it
changes anything. To fix one, add it again with `agy-switch add`.

## Where things live

| What | Where |
| :-- | :-- |
| Saved accounts and their sign-in tokens | `~/.agy-switch/accounts.json`, readable only by you (mode 0600) |
| T3 Code sign-in, which its Gemini runs read | `~/.t3/userdata/providers/antigravity/*/antigravity-acp/antigravity-oauth-token`. T3 Code runs agy with its own profile and keeps this sign-in in a file, not the keychain. Where T3 Code's old Antigravity server left an `acp_token.json` beside it, agy-switch keeps that in step too |
| agy CLI sign-in | On macOS, the keychain item `gemini` / `antigravity`, which the CLI reads first. Then `~/.gemini/antigravity-cli/antigravity-oauth-token`, the only one on Windows and Linux |
| agy's sign-in client | `~/.agy-switch/oauth-client.json`, readable only by you, found in the agy binary on first use |
| agy-switch itself, after `install` (Windows) | `%LOCALAPPDATA%\agy-switch\agy-switch.exe`, on your PATH, with an `agy-switch` shortcut in the Start menu |
| Remote MCP plugin sign-ins | On macOS, `antigravity.plugins` keychain items (scoped per Google account), plus `plugin-secrets.json` where used. `switch` carries over the newest unexpired token to the target account |

The first time agy-switch writes over a sign-in file, it keeps the old one beside
it with a `.bak` ending. On macOS, the first time it writes over a keychain
sign-in that isn't one of your saved accounts, such as the agy CLI's own login,
it keeps that one in `~/.agy-switch/agy-cli-keychain.bak`, readable only by you.
To put it back:

```sh
printf 'add-generic-password -U -s gemini -a antigravity -w %s\n' "$(cat ~/.agy-switch/agy-cli-keychain.bak)" | security -i
```

Like the agy CLI, agy-switch sends the sign-in to `security` on stdin, so it never
shows in the process list.

agy-switch connects only to Google, for sign-in, account details and quota.
Quota comes from Google's internal Antigravity endpoints, which can change
without notice.

## Exit codes

| Code | Meaning |
| :-: | :-- |
| 0 | Done |
| 1 | Something failed: network, sign-in or setup |
| 2 | The command needs fixing: an unknown account or flag, or an account that can't run agents |

## Development

```sh
bun install          # dev tools only; agy-switch has no runtime dependencies
bun test
bun run typecheck
bun run build:win-arm64   # dist/agy-switch.exe; build:win-x64 for Intel or AMD
```

Tests set `HOME` to a temporary folder, so they don't touch your real accounts.
On macOS that folder gets a keychain of its own, and each test that writes
checks first that agy-switch reads that keychain, and stops if it doesn't.
Elsewhere the keychain tests are skipped. `AGY_SWITCH_NO_OPEN=1` keeps
agy-switch from opening a browser.

## License

MIT
