import "./style.css";
import { VirtualFS } from "./fs";
import { checkAnswer, LEVELS, type Level } from "./levels";
import { COMMAND_HELP, COMMANDS, run } from "./shell";
import { buildWorld } from "./world";

type Save = { level: number; solved: number[]; hints: Record<number, number> };
const SAVE_KEY = "root-cause.save.v1";

function loadSave(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "");
    if (typeof raw.level === "number") return { level: raw.level, solved: raw.solved ?? [], hints: raw.hints ?? {} };
  } catch {
    /* first visit */
  }
  return { level: 0, solved: [], hints: {} };
}

// ?demo plays a short scripted session without touching saved progress.
const DEMO = new URLSearchParams(location.search).has("demo");
const save = DEMO ? { level: 1, solved: [1], hints: {} } : loadSave();
const persist = () => {
  if (!DEMO) localStorage.setItem(SAVE_KEY, JSON.stringify(save));
};
const fs = new VirtualFS(buildWorld());
let cwd = LEVELS[save.level]?.cwd ?? fs.home;
const history: string[] = [];
let historyIndex = 0;

const screen = document.getElementById("screen")!;
const input = document.getElementById("input") as HTMLInputElement;
const promptEl = document.getElementById("prompt")!;
const missionTitle = document.getElementById("mission-title")!;
const missionQuestion = document.getElementById("mission-question")!;
const pips = document.getElementById("pips")!;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const level = (): Level | undefined => LEVELS[save.level];
const displayPath = (path: string) => (path === fs.home ? "~" : path.startsWith(fs.home + "/") ? "~" + path.slice(fs.home.length) : path);
const promptText = () => `analyst@shop-01:${displayPath(cwd)}$`;

function print(text: string, cls = "") {
  const block = document.createElement("div");
  block.className = `line ${cls}`;
  block.textContent = text.replace(/\n$/, "");
  screen.appendChild(block);
  screen.scrollTop = screen.scrollHeight;
}

function printHtml(html: string, cls = "") {
  const block = document.createElement("div");
  block.className = `line ${cls}`;
  block.innerHTML = html;
  screen.appendChild(block);
  screen.scrollTop = screen.scrollHeight;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const code = (s: string) => `<code>${esc(s)}</code>`;

function renderHud() {
  const current = level();
  missionTitle.textContent = current ? `Mission ${current.id}/${LEVELS.length} · ${current.title}` : "Case closed";
  missionQuestion.textContent = current ? current.question : "All missions solved. Type 'levels' to replay one.";
  pips.replaceChildren(
    ...LEVELS.map((l, i) => {
      const pip = document.createElement("button");
      pip.className = `pip ${save.solved.includes(l.id) ? "done" : ""} ${i === save.level ? "current" : ""}`;
      pip.title = `${l.id}. ${l.title}${save.solved.includes(l.id) ? " (solved)" : ""}`;
      pip.setAttribute("aria-label", pip.title);
      pip.disabled = !save.solved.includes(l.id) && i !== save.level && !save.solved.includes(LEVELS[i - 1]?.id ?? -1);
      pip.onclick = () => startLevel(i);
      return pip;
    }),
  );
  promptEl.textContent = promptText();
}

function announce(l: Level) {
  print("");
  printHtml(`<span class="tag">MISSION ${l.id}</span> <strong>${esc(l.title)}</strong>`, "mission");
  print(l.story, "dim");
  printHtml(`<span class="q">?</span> ${esc(l.question)}`, "question");
  print("");
}

function startLevel(index: number) {
  save.level = index;
  persist();
  const l = LEVELS[index];
  if (l) {
    cwd = l.cwd;
    announce(l);
  }
  renderHud();
}

async function submit(answer: string) {
  const l = level();
  if (!l) return print("There is nothing left to solve. Type 'levels' to replay a mission.");
  if (!answer.trim()) return print("usage: submit <answer>", "err");
  if (!(await checkAnswer(l, answer))) {
    print(`✗ "${answer.trim()}" is not it. Keep digging, or type 'hint'.`, "err");
    return;
  }
  if (!save.solved.includes(l.id)) save.solved.push(l.id);
  persist();
  printHtml(`<span class="ok">✓ Correct.</span> ${esc(l.debrief)}`, "debrief");
  if (save.level + 1 < LEVELS.length) {
    startLevel(save.level + 1);
  } else {
    save.level = LEVELS.length;
    persist();
    renderHud();
    print("");
    printHtml(`<span class="ok">■ CASE CLOSED.</span> You traced the breach from the first request to the backdoor. Hints used: ${Object.values(save.hints).reduce((a, b) => a + b, 0)}.`, "mission");
    print("Thanks for playing Root Cause. Type 'levels' to replay any mission, or 'reset' to start over.", "dim");
  }
}

function help() {
  printHtml(
    [
      "<strong>Game</strong>",
      `  ${code("mission")}            show the current question`,
      `  ${code("submit <answer>")}    answer it`,
      `  ${code("hint")}               get a nudge (three per mission, each more direct)`,
      `  ${code("levels")} · ${code("level N")}   list missions / jump to a solved one`,
      `  ${code("clear")} · ${code("reset")}       clear the screen / wipe your progress`,
      "",
      "<strong>Shell</strong>  (pipes work: " + code("cmd | cmd") + ")",
      ...COMMAND_HELP.map(([c, d]) => `  ${code(c.padEnd(40))} ${esc(d)}`),
      "",
      `Keys: <kbd>↑</kbd>/<kbd>↓</kbd> history, <kbd>Tab</kbd> completes, <kbd>Ctrl</kbd>+<kbd>L</kbd> clears.`,
    ].join("\n"),
    "help",
  );
}

async function execute(line: string) {
  printHtml(`<span class="p">${esc(promptText())}</span> ${esc(line)}`, "echo");
  const trimmed = line.trim();
  if (!trimmed) return;
  history.push(trimmed);
  historyIndex = history.length;
  const [word, ...rest] = trimmed.split(/\s+/);
  const arg = trimmed.slice(word.length).trim();
  switch (word) {
    case "help":
      return help();
    case "clear":
      screen.replaceChildren();
      return;
    case "mission": {
      const l = level();
      return l ? announce(l) : print("All missions solved.");
    }
    case "submit":
      return submit(arg);
    case "hint": {
      const l = level();
      if (!l) return print("No open mission.");
      const used = save.hints[l.id] ?? 0;
      if (used >= l.hints.length) return printHtml(`No more hints. The last one was: ${code(l.hints[l.hints.length - 1])}`, "hint");
      save.hints[l.id] = used + 1;
      persist();
      return printHtml(`💡 Hint ${used + 1}/${l.hints.length}: ${esc(l.hints[used]).replace(/`([^`]+)`/g, "<code>$1</code>")}`, "hint");
    }
    case "levels":
      LEVELS.forEach((l, i) =>
        print(`  ${save.solved.includes(l.id) ? "✓" : i === save.level ? "▸" : " "} ${l.id}. ${l.title}`, save.solved.includes(l.id) ? "" : "dim"),
      );
      return print("Type 'level N' to jump to a solved mission or the current one.", "dim");
    case "level": {
      const n = Number.parseInt(rest[0] ?? "", 10);
      const index = LEVELS.findIndex((l) => l.id === n);
      if (index === -1) return print("usage: level N", "err");
      if (!save.solved.includes(n) && index !== save.level && !save.solved.includes(LEVELS[index - 1]?.id ?? -1))
        return print("Solve the earlier missions first.", "err");
      return startLevel(index);
    }
    case "reset":
      localStorage.removeItem(SAVE_KEY);
      save.level = 0;
      save.solved = [];
      save.hints = {};
      screen.replaceChildren();
      boot(true);
      return;
    case "history":
      return print(history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`).join("\n"));
    case "whoami":
      return print("analyst");
    case "sudo":
    case "rm":
    case "vim":
    case "nano":
      return print(`${word}: this is a read-only crime scene. Evidence stays untouched.`, "err");
  }
  const result = run(trimmed, fs, cwd);
  cwd = result.cwd;
  if (result.output.out) {
    const text = result.output.out;
    const MAX = 2000;
    const list = text.split("\n");
    print(list.length > MAX ? list.slice(0, MAX).join("\n") + `\n… ${list.length - MAX} more lines (use head, grep or wc)` : text);
  }
  if (result.output.err) print(result.output.err, "err");
  renderHud();
}

function complete() {
  const value = input.value;
  const words = value.split(/\s+/);
  const last = words[words.length - 1] ?? "";
  const first = words.length === 1 && !value.includes("|") ? true : /\|\s*\S*$/.test(value);
  let candidates: string[];
  if (first) {
    candidates = [...Object.keys(COMMANDS), "help", "hint", "submit", "mission", "levels", "clear"].filter((c) => c.startsWith(last));
  } else {
    const slash = last.lastIndexOf("/");
    const dirPart = slash >= 0 ? last.slice(0, slash + 1) : "";
    const base = slash >= 0 ? last.slice(slash + 1) : last;
    const dir = fs.resolve(dirPart || ".", cwd);
    candidates = fs
      .list(dir)
      .filter((n) => n.startsWith(base) && (base.startsWith(".") || !n.startsWith(".")))
      .map((n) => dirPart + n);
  }
  if (!candidates.length) return;
  if (candidates.length === 1) {
    const done = candidates[0];
    input.value = value.slice(0, value.length - last.length) + done + (done.endsWith("/") ? "" : " ");
    return;
  }
  let prefix = candidates[0];
  for (const c of candidates) while (!c.startsWith(prefix)) prefix = prefix.slice(0, -1);
  if (prefix.length > last.length) input.value = value.slice(0, value.length - last.length) + prefix;
  else print(candidates.join("  "), "dim");
}

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    const line = input.value;
    input.value = "";
    void execute(line);
  } else if (event.key === "ArrowUp") {
    if (historyIndex > 0) input.value = history[--historyIndex];
    event.preventDefault();
  } else if (event.key === "ArrowDown") {
    historyIndex = Math.min(history.length, historyIndex + 1);
    input.value = history[historyIndex] ?? "";
    event.preventDefault();
  } else if (event.key === "Tab") {
    event.preventDefault();
    complete();
  } else if (event.key === "l" && event.ctrlKey) {
    event.preventDefault();
    screen.replaceChildren();
  }
});
document.getElementById("terminal")!.addEventListener("click", () => {
  if (!window.getSelection()?.toString()) input.focus();
});

const BANNER = String.raw`
  ____             _      ____
 |  _ \ ___   ___ | |_   / ___|__ _ _   _ ___  ___
 | |_) / _ \ / _ \| __| | |   / _' | | | / __|/ _ \
 |  _ < (_) | (_) | |_  | |__| (_| | |_| \__ \  __/
 |_| \_\___/ \___/ \__|  \____\__,_|\__,_|___/\___|
`;

const logs = fs.walk("/var/log");
const logLines = logs.reduce((n, p) => n + (fs.read(p) ?? "").split("\n").length - 1, 0);

async function boot(fresh = false) {
  input.disabled = true;
  const lines = [
    "[    0.000000] Linux shop-01 6.8.0-moonbrew x86_64",
    "[    0.004211] Mounting evidence snapshot (read-only)… ok",
    `[    0.009876] Loading /var/log … ${logs.length} logs, ${logLines.toLocaleString("en-US")} lines`,
    "[    0.010442] Incident INC-4721 assigned to: analyst",
  ];
  for (const line of lines) {
    print(line, "boot");
    if (!reducedMotion) await new Promise((r) => setTimeout(r, 140));
  }
  print(BANNER, "banner");
  print("An incident response puzzle. Type 'help' for commands, 'hint' when stuck.", "dim");
  if (!fresh && !DEMO && save.solved.length) print(`Welcome back. ${save.solved.length}/${LEVELS.length} missions solved.`, "dim");
  const l = level();
  if (l) {
    cwd = l.cwd;
    announce(l);
  } else {
    print("You have closed the case. Type 'levels' to replay a mission.", "dim");
  }
  renderHud();
  input.disabled = false;
  input.focus();
}

async function demo() {
  for (const line of [
    "hint",
    "wc -l access.log",
    "head -n 3 access.log",
    "cut -d ' ' -f 1 access.log | head -n 5",
  ]) {
    await execute(line);
  }
}

void boot().then(() => (DEMO ? demo() : undefined));
