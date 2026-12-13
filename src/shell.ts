import { basename, VirtualFS } from "./fs";

/*
 * A small, honest subset of a POSIX shell: quoting, pipes, and the text tools
 * an incident responder reaches for first. Behaviour follows GNU coreutils
 * closely enough that what you learn here works on a real server.
 */

export type Output = { out: string; err: string };
type Ctx = { fs: VirtualFS; cwd: string; setCwd: (dir: string) => void };
type Command = (args: string[], stdin: string | null, ctx: Ctx) => Output;

const ok = (out: string): Output => ({ out, err: "" });
const fail = (err: string): Output => ({ out: "", err });

export class ShellError extends Error {}

/** Split a command line into pipeline stages of words, honouring quotes and escapes. */
export function tokenize(line: string): string[][] {
  const stages: string[][] = [[]];
  let word = "";
  let inWord = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && (line[i + 1] === '"' || line[i + 1] === "\\")) word += line[++i];
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[++i];
      inWord = true;
    } else if (c === "|") {
      if (inWord) stages[stages.length - 1].push(word);
      word = "";
      inWord = false;
      stages.push([]);
    } else if (/\s/.test(c)) {
      if (inWord) stages[stages.length - 1].push(word);
      word = "";
      inWord = false;
    } else {
      word += c;
      inWord = true;
    }
  }
  if (quote) throw new ShellError("unterminated quote");
  if (inWord) stages[stages.length - 1].push(word);
  if (stages.some((s) => s.length === 0) && stages.length > 1) throw new ShellError("syntax error near `|'");
  return stages.filter((s) => s.length);
}

/** Parse "-abc" style flags; returns remaining positional args. */
function flags(args: string[], withValue: string[] = []): { set: Set<string>; values: Record<string, string>; rest: string[] } {
  const set = new Set<string>();
  const values: Record<string, string> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("-") && a.length > 1 && !/^-\d/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const f = a[j];
        if (withValue.includes(f)) {
          const inline = a.slice(j + 1);
          values[f] = inline || args[++i] || "";
          break;
        }
        set.add(f);
      }
    } else rest.push(a);
  }
  return { set, values, rest };
}

const lines = (text: string) => {
  const list = text.split("\n");
  if (list.length && list[list.length - 1] === "") list.pop();
  return list;
};
const joinLines = (list: string[]) => (list.length ? list.join("\n") + "\n" : "");

/** Contents of the named files, or stdin when there are none. */
function inputs(files: string[], stdin: string | null, ctx: Ctx, cmd: string): { name: string; text: string }[] | Output {
  if (!files.length) {
    if (stdin === null) return fail(`${cmd}: missing file operand`);
    return [{ name: "(standard input)", text: stdin }];
  }
  const result: { name: string; text: string }[] = [];
  for (const f of files) {
    const path = ctx.fs.resolve(f, ctx.cwd);
    if (ctx.fs.isDir(path)) return fail(`${cmd}: ${f}: Is a directory`);
    const text = ctx.fs.read(path);
    if (text === undefined) return fail(`${cmd}: ${f}: No such file or directory`);
    result.push({ name: f, text });
  }
  return result;
}

function globToRegex(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

function decodeBase64(text: string): string {
  const clean = text.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

export const COMMANDS: Record<string, Command> = {
  pwd: (_a, _s, ctx) => ok(ctx.cwd + "\n"),

  cd: (args, _s, ctx) => {
    const target = ctx.fs.resolve(args[0] ?? "~", ctx.cwd);
    if (!ctx.fs.isDir(target)) return fail(`cd: ${args[0]}: ${ctx.fs.isFile(target) ? "Not a directory" : "No such file or directory"}`);
    ctx.setCwd(target);
    return ok("");
  },

  ls: (args, _s, ctx) => {
    const { set, rest } = flags(args);
    const all = set.has("a");
    const long = set.has("l");
    const targets = rest.length ? rest : ["."];
    const blocks: string[] = [];
    for (const t of targets) {
      const path = ctx.fs.resolve(t, ctx.cwd);
      if (ctx.fs.isFile(path)) {
        blocks.push(t);
        continue;
      }
      if (!ctx.fs.isDir(path)) return fail(`ls: cannot access '${t}': No such file or directory`);
      let names = ctx.fs.list(path);
      if (!all) names = names.filter((n) => !n.startsWith("."));
      else names = ["./", "../", ...names];
      const body = long
        ? names
            .map((n) => {
              const isDir = n.endsWith("/");
              const size = isDir ? 4096 : new TextEncoder().encode(ctx.fs.read(`${path === "/" ? "" : path}/${n}`) ?? "").length;
              return `${isDir ? "drwxr-xr-x" : "-rw-r--r--"}  ${String(size).padStart(8)}  ${n}`;
            })
            .join("\n")
        : names.join("  ");
      blocks.push(targets.length > 1 ? `${t}:\n${body}` : body);
    }
    return ok(blocks.filter(Boolean).join("\n\n") + (blocks.some(Boolean) ? "\n" : ""));
  },

  cat: (args, stdin, ctx) => {
    const src = inputs(args, stdin, ctx, "cat");
    return Array.isArray(src) ? ok(src.map((s) => s.text).join("")) : src;
  },

  head: (args, stdin, ctx) => headTail(args, stdin, ctx, "head"),
  tail: (args, stdin, ctx) => headTail(args, stdin, ctx, "tail"),

  grep: (args, stdin, ctx) => {
    const { set, rest } = flags(args, ["e"]);
    const pattern = rest.shift();
    if (pattern === undefined) return fail("usage: grep [-icnvorhE] PATTERN [FILE...]");
    let regex: RegExp;
    try {
      regex = new RegExp(set.has("F") ? pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pattern, set.has("i") ? "i" : "");
    } catch {
      return fail(`grep: invalid regular expression: ${pattern}`);
    }
    let files = rest;
    if (set.has("r") || set.has("R")) {
      const roots = files.length ? files : ["."];
      files = roots.flatMap((r) => ctx.fs.walk(ctx.fs.resolve(r, ctx.cwd)));
      if (!files.length) return fail(`grep: ${roots[0]}: No such file or directory`);
    }
    const src = inputs(files, stdin, ctx, "grep");
    if (!Array.isArray(src)) return src;
    const prefix = src.length > 1 && !set.has("h");
    const out: string[] = [];
    for (const { name, text } of src) {
      let count = 0;
      lines(text).forEach((line, i) => {
        const hit = regex.test(line) !== set.has("v");
        if (!hit) return;
        count++;
        if (set.has("c")) return;
        const parts = set.has("o") && !set.has("v") ? [...line.matchAll(new RegExp(regex.source, regex.flags + "g"))].map((m) => m[0]) : [line];
        for (const p of parts) out.push(`${prefix ? name + ":" : ""}${set.has("n") ? i + 1 + ":" : ""}${p}`);
      });
      if (set.has("c")) out.push(`${prefix ? name + ":" : ""}${count}`);
    }
    return ok(joinLines(out));
  },

  wc: (args, stdin, ctx) => {
    const { set, rest } = flags(args);
    const src = inputs(rest, stdin, ctx, "wc");
    if (!Array.isArray(src)) return src;
    const only = set.size ? set : new Set(["l", "w", "c"]);
    const rows = src.map(({ name, text }) => {
      const cols: number[] = [];
      if (only.has("l")) cols.push((text.match(/\n/g) ?? []).length);
      if (only.has("w")) cols.push(text.split(/\s+/).filter(Boolean).length);
      if (only.has("c")) cols.push(new TextEncoder().encode(text).length);
      return cols.join(" ") + (rest.length ? " " + name : "");
    });
    return ok(joinLines(rows));
  },

  sort: (args, stdin, ctx) => {
    const { set, values, rest } = flags(args, ["k", "t"]);
    const src = inputs(rest, stdin, ctx, "sort");
    if (!Array.isArray(src)) return src;
    let list = src.flatMap((s) => lines(s.text));
    const key = values.k ? Number.parseInt(values.k, 10) : 0;
    const sep = values.t;
    const field = (line: string) => {
      if (!key) return line;
      const parts = sep ? line.split(sep) : line.trim().split(/\s+/);
      return parts.slice(key - 1).join(sep ?? " ");
    };
    const numeric = set.has("n");
    list.sort((a, b) => {
      const fa = field(a);
      const fb = field(b);
      if (numeric) {
        const d = (Number.parseFloat(fa) || 0) - (Number.parseFloat(fb) || 0);
        if (d) return d;
      }
      return fa < fb ? -1 : fa > fb ? 1 : 0;
    });
    if (set.has("r")) list.reverse();
    if (set.has("u")) list = list.filter((l, i) => i === 0 || l !== list[i - 1]);
    return ok(joinLines(list));
  },

  uniq: (args, stdin, ctx) => {
    const { set, rest } = flags(args);
    const src = inputs(rest, stdin, ctx, "uniq");
    if (!Array.isArray(src)) return src;
    const out: string[] = [];
    let prev: string | null = null;
    let count = 0;
    const flush = () => {
      if (prev === null) return;
      if (set.has("d") && count < 2) return;
      out.push(set.has("c") ? `${String(count).padStart(7)} ${prev}` : prev);
    };
    for (const line of src.flatMap((s) => lines(s.text))) {
      if (line === prev) count++;
      else {
        flush();
        prev = line;
        count = 1;
      }
    }
    flush();
    return ok(joinLines(out));
  },

  cut: (args, stdin, ctx) => {
    const { values, rest } = flags(args, ["d", "f", "c"]);
    if (!values.f && !values.c) return fail("cut: you must specify a list of fields (-f) or characters (-c)");
    const src = inputs(rest, stdin, ctx, "cut");
    if (!Array.isArray(src)) return src;
    const ranges = (values.f ?? values.c).split(",").map((part) => {
      const [a, b] = part.split("-");
      const start = a ? Number.parseInt(a, 10) : 1;
      const end = part.includes("-") ? (b ? Number.parseInt(b, 10) : Infinity) : start;
      return [start, end] as const;
    });
    const pick = (n: number) => ranges.some(([s, e]) => n >= s && n <= e);
    const delim = values.d ?? "\t";
    const out = src.flatMap((s) => lines(s.text)).map((line) => {
      if (values.c) return [...line].filter((_, i) => pick(i + 1)).join("");
      if (!line.includes(delim)) return line;
      return line.split(delim).filter((_, i) => pick(i + 1)).join(delim);
    });
    return ok(joinLines(out));
  },

  base64: (args, stdin, ctx) => {
    const { set, rest } = flags(args);
    const src = inputs(rest, stdin, ctx, "base64");
    if (!Array.isArray(src)) return src;
    const text = src.map((s) => s.text).join("");
    try {
      return ok(set.has("d") ? decodeBase64(text) : encodeBase64(text) + "\n");
    } catch {
      return fail("base64: invalid input");
    }
  },

  urldecode: (args, stdin, ctx) => {
    const src = inputs(args, stdin, ctx, "urldecode");
    if (!Array.isArray(src)) return src;
    const text = src.map((s) => s.text).join("");
    try {
      return ok(decodeURIComponent(text.replace(/\+/g, " ")));
    } catch {
      return fail("urldecode: malformed % sequence");
    }
  },

  find: (args, _s, ctx) => {
    const roots: string[] = [];
    let name: RegExp | null = null;
    let type: string | null = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-name" || args[i] === "-iname") {
        const g = args[++i] ?? "";
        name = new RegExp(globToRegex(g).source, args[i - 1] === "-iname" ? "i" : "");
      } else if (args[i] === "-type") type = args[++i] ?? null;
      else roots.push(args[i]);
    }
    const out: string[] = [];
    for (const r of roots.length ? roots : ["."]) {
      const root = ctx.fs.resolve(r, ctx.cwd);
      if (!ctx.fs.isDir(root) && !ctx.fs.isFile(root)) return fail(`find: '${r}': No such file or directory`);
      const files = ctx.fs.walk(root);
      const dirs = new Set<string>();
      for (const f of files) {
        let d = f.slice(0, f.lastIndexOf("/"));
        while (d.length >= root.length && d !== "") {
          dirs.add(d);
          d = d.slice(0, d.lastIndexOf("/"));
        }
      }
      const entries = [
        ...(type === "f" ? [] : [...dirs].map((d) => ({ path: d, dir: true }))),
        ...(type === "d" ? [] : files.map((f) => ({ path: f, dir: false }))),
      ].sort((a, b) => a.path.localeCompare(b.path));
      for (const e of entries) {
        if (name && !name.test(basename(e.path))) continue;
        out.push(r.startsWith("/") || r.startsWith("~") ? e.path : (r === "." ? "." : r) + e.path.slice(root.length));
      }
    }
    return ok(joinLines(out));
  },

  echo: (args) => ok(args.join(" ") + "\n"),
};

function headTail(args: string[], stdin: string | null, ctx: Ctx, cmd: "head" | "tail"): Output {
  const normalized = args.map((a) => (/^-\d+$/.test(a) ? ["-n", a.slice(1)] : [a])).flat();
  const { values, rest } = flags(normalized, ["n"]);
  const n = values.n !== undefined ? Number.parseInt(values.n, 10) : 10;
  if (Number.isNaN(n)) return fail(`${cmd}: invalid number of lines: '${values.n}'`);
  const src = inputs(rest, stdin, ctx, cmd);
  if (!Array.isArray(src)) return src;
  const out = src.map(({ name, text }) => {
    const list = lines(text);
    const picked = cmd === "head" ? list.slice(0, n) : list.slice(Math.max(0, list.length - n));
    return (src.length > 1 ? `==> ${name} <==\n` : "") + joinLines(picked);
  });
  return ok(out.join(src.length > 1 ? "\n" : ""));
}

export const COMMAND_HELP: [string, string][] = [
  ["ls [-a] [-l] [dir]", "list files (-a shows hidden ones)"],
  ["cd DIR · pwd", "change / show the current directory"],
  ["cat FILE", "print a file"],
  ["head / tail [-n N] FILE", "first / last N lines"],
  ["grep [-i -v -c -n -o -r] PATTERN [FILE]", "lines matching a regular expression"],
  ["wc [-l]", "count lines, words, bytes"],
  ["sort [-n -r -u] [-k N] [-t SEP]", "sort lines"],
  ["uniq [-c]", "collapse repeated adjacent lines (-c counts them)"],
  ["cut -d SEP -f N", "pick fields from each line"],
  ["find [dir] [-name GLOB] [-type f|d]", "search for files"],
  ["base64 [-d] · urldecode", "encode / decode"],
  ["echo TEXT", "print text"],
];

/** Run one command line. Pipes feed each stage's output into the next. */
export function run(line: string, fs: VirtualFS, cwd: string): { output: Output; cwd: string } {
  let current = cwd;
  const ctx: Ctx = { fs, cwd, setCwd: (d) => (current = d) };
  let stages: string[][];
  try {
    stages = tokenize(line);
  } catch (error) {
    return { output: fail(`sh: ${(error as Error).message}`), cwd };
  }
  let stdin: string | null = null;
  let err = "";
  for (const [name, ...args] of stages) {
    const command = COMMANDS[name];
    if (!command) return { output: { out: "", err: err + `${name}: command not found\n` }, cwd: current };
    const result = command(args, stdin, ctx);
    if (result.err) err += result.err.endsWith("\n") ? result.err : result.err + "\n";
    stdin = result.out;
  }
  return { output: { out: stdin ?? "", err }, cwd: current };
}
