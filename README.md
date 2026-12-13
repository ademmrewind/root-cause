# Root Cause

**An incident-response puzzle game that runs in your browser's terminal.** A small online coffee shop has been breached overnight. Your job is to work out what happened by investigating its server with `grep`, `sort`, `uniq`, `cut`, `find` and `base64`: who got in, how, what they left behind and what they took.

**▶ Play:** https://ademmrewind.github.io/root-cause/

[![CI & deploy](https://github.com/ademmrewind/root-cause/actions/workflows/ci.yml/badge.svg)](https://github.com/ademmrewind/root-cause/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Dependencies](https://img.shields.io/badge/runtime_dependencies-0-brightgreen)
![License](https://img.shields.io/badge/license-MIT-green)

![Root Cause terminal](docs/screenshot.png)

## The game

You are the on-call analyst for **INC-4721**: customers say their cards were charged after buying from Moonbrew Coffee. The game has eight missions, and each one asks a single question about the breach:

| # | Mission | You learn to… |
| --- | --- | --- |
| 1 | First shift | find your way around with `ls` and `cat` |
| 2 | The loudest client | count requests per IP with `cut \| sort \| uniq -c \| sort -nr` |
| 3 | Way in | spot an SSH brute force that worked, in `auth.log` |
| 4 | Hidden in plain sight | find hidden files and decode a base64 dropper |
| 5 | Staying power | find cron-based persistence |
| 6 | The front door | decode a SQL injection from URL-encoded web logs |
| 7 | How much | scope the damage, filtering out legitimate activity |
| 8 | Patient zero | build the timeline back to the first request |

**How to play:**

- Type `submit <answer>` to answer a mission.
- Every mission has **three hints**, each more direct than the last. The final hint is always the command that solves it.
- After each correct answer, a debrief explains what the finding means in a real incident.
- Progress is saved in your browser.

There is no "hacking" in the game. You play the defender, reading evidence that is already on disk.

## The terminal

The shell is written from scratch in TypeScript and behaves like the GNU tools, so what you practise here works on a real Linux box:

- **Pipes and quoting:** `grep 'Failed password' auth.log | cut -d ' ' -f 11 | sort | uniq -c`.
- **Commands:**
  - `ls -a/-l`, `cd`, `pwd`, `cat`, `head`/`tail -n`;
  - `grep -i -v -c -n -o -r` with regular expressions;
  - `sort -n -r -u -k -t`, `uniq -c`, `cut -d -f/-c`, `wc -l`;
  - `find -name/-type`, `base64 -d`, `urldecode`, `echo`.
- **Keyboard:** <kbd>↑</kbd>/<kbd>↓</kbd> for history, <kbd>Tab</kbd> to complete commands and paths, <kbd>Ctrl</kbd>+<kbd>L</kbd> to clear the screen.
- **Read-only:** `rm`, `vim` and `sudo` politely refuse, because the server is a crime scene.

## How it is built

```
src/
├── world.ts    # the breached server: seeded generators for access.log, auth.log, cron, home dirs
├── fs.ts       # tiny read-only virtual file system
├── shell.ts    # tokenizer (quotes, escapes, pipes) + coreutils-style commands
├── levels.ts   # missions, hints, debriefs; answers stored as SHA-256 hashes
└── main.ts     # terminal UI: scrollback, prompt, history, tab completion, saves
```

- **Deterministic world.** Every log line comes from a seeded generator, so every player sees the same server. That server also includes realistic noise: about 60 customers, a busy SEO crawler as a red herring, and the shop owner's own admin exports.
- **No spoilers in the source.** Answers are compared as SHA-256 hashes, so reading `levels.ts` does not give them away. *The tests do contain a full walkthrough.*
- **Tested end to end.** For every mission, the test suite runs its final hint through the real shell, extracts the answer from the output and checks it against the stored hash. A change that makes a mission unsolvable fails CI.
- **Safe data.** All IP addresses come from the RFC 5737 documentation ranges, and the company, people and domains are invented.

## Run locally

```bash
git clone https://github.com/ademmrewind/root-cause.git
cd root-cause
npm install
npm run dev      # http://localhost:5173/root-cause/
npm test         # shell unit tests + full walkthrough (spoilers!)
npm run build
```

Add `?demo` to the URL to watch a short scripted session that does not touch your saved progress.

## Ideas for more missions

New missions only need files in `world.ts` and an entry in `levels.ts`. Some ideas:

- a web shell hidden in an upload folder;
- a malicious SSH key in `authorized_keys`;
- DNS exfiltration in resolver logs.

Pull requests are welcome.

## License

[MIT](LICENSE) © Adem
