import { expect, test } from "vitest";
import { VirtualFS } from "../src/fs";
import { run, tokenize } from "../src/shell";

const fs = new VirtualFS({
  "/home/analyst/a.txt": "banana\napple\ncherry\napple\n",
  "/home/analyst/n.txt": "10 x\n9 y\n100 z\n",
  "/home/analyst/csv.txt": "id,name,role\n1,alice,admin\n2,bob,user\n",
  "/home/analyst/.secret": "aGVsbG8gd29ybGQ=\n", // "hello world" secretscan:ignore
  "/home/analyst/sub/deep/file.log": "ERROR one\nok\nerror two\n",
});
const sh = (line: string, cwd = "/home/analyst") => run(line, fs, cwd);
const out = (line: string, cwd?: string) => sh(line, cwd).output.out;

test("tokenizer handles quotes, escapes and pipes", () => {
  expect(tokenize(`grep "a b" 'c|d' e\\ f | wc -l`)).toEqual([["grep", "a b", "c|d", "e f"], ["wc", "-l"]]);
  expect(() => tokenize(`echo "open`)).toThrow("unterminated");
  expect(sh("cat a.txt | | wc").output.err).toContain("syntax error");
});

test("ls, hidden files, cd and pwd", () => {
  expect(out("ls")).toBe("a.txt  csv.txt  n.txt  sub/\n");
  expect(out("ls -a")).toContain(".secret");
  const moved = sh("cd sub/deep");
  expect(moved.cwd).toBe("/home/analyst/sub/deep");
  expect(out("pwd", moved.cwd)).toBe("/home/analyst/sub/deep\n");
  expect(sh("cd ../..", moved.cwd).cwd).toBe("/home/analyst");
  expect(sh("cd ~", "/").cwd).toBe("/home/analyst");
  expect(sh("cd nope").output.err).toContain("No such file");
  expect(sh("cd a.txt").output.err).toContain("Not a directory");
});

test("cat, head, tail", () => {
  expect(out("head -n 2 a.txt")).toBe("banana\napple\n");
  expect(out("head -1 a.txt")).toBe("banana\n");
  expect(out("tail -n 1 a.txt")).toBe("apple\n");
  expect(out("cat a.txt | head -n 1")).toBe("banana\n");
  expect(sh("cat missing").output.err).toContain("No such file or directory");
  expect(sh("cat sub").output.err).toContain("Is a directory");
});

test("grep flags", () => {
  expect(out("grep apple a.txt")).toBe("apple\napple\n");
  expect(out("grep -c apple a.txt")).toBe("2\n");
  expect(out("grep -v apple a.txt")).toBe("banana\ncherry\n");
  expect(out("grep -n cherry a.txt")).toBe("3:cherry\n");
  expect(out("grep -i error sub/deep/file.log")).toBe("ERROR one\nerror two\n");
  expect(out("grep -o 'e[a-z]r' a.txt")).toBe("err\n");
  expect(out("grep -r ERROR .")).toBe("/home/analyst/sub/deep/file.log:ERROR one\n");
  expect(sh("grep '(' a.txt").output.err).toContain("invalid regular expression");
});

test("sort, uniq, wc, cut", () => {
  expect(out("sort a.txt | uniq -c")).toBe("      2 apple\n      1 banana\n      1 cherry\n");
  expect(out("sort -n n.txt")).toBe("9 y\n10 x\n100 z\n");
  expect(out("sort -nr n.txt | head -n 1")).toBe("100 z\n");
  expect(out("sort -u a.txt")).toBe("apple\nbanana\ncherry\n");
  expect(out("sort -t , -k 2 csv.txt")).toBe("1,alice,admin\n2,bob,user\nid,name,role\n");
  expect(out("wc -l a.txt")).toBe("4 a.txt\n");
  expect(out("cat a.txt | wc -l")).toBe("4\n");
  expect(out("cut -d , -f 2 csv.txt")).toBe("name\nalice\nbob\n");
  expect(out("cut -d , -f 1,3 csv.txt")).toBe("id,role\n1,admin\n2,user\n");
  expect(out("cut -c 1-3 a.txt | head -n 1")).toBe("ban\n");
});

test("find, base64, urldecode, echo, unknown commands", () => {
  expect(out("find . -name '*.log'")).toBe("./sub/deep/file.log\n");
  expect(out("find /home/analyst/sub -type d")).toBe("/home/analyst/sub\n/home/analyst/sub/deep\n");
  expect(out("cat .secret | base64 -d")).toBe("hello world");
  expect(out("echo hi | base64")).toBe("aGkK\n");
  expect(out("echo a%20b%27c | urldecode")).toBe("a b'c\n");
  expect(sh("rm -rf /").output.err).toBe("rm: command not found\n");
});
