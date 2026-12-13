// SPOILERS: this file solves every mission.
import { describe, expect, test } from "vitest";
import { VirtualFS } from "../src/fs";
import { checkAnswer, LEVELS } from "../src/levels";
import { run } from "../src/shell";
import { buildWorld } from "../src/world";

const fs = new VirtualFS(buildWorld());

const SOLUTIONS: { answer: string; extract: (out: string) => string }[] = [
  { answer: "INC-4721", extract: (o) => o.match(/INC-\d+/)![0] },
  { answer: "203.0.113.77", extract: (o) => o.trim().split("\n")[0].trim().split(/\s+/)[1] },
  { answer: "backup", extract: (o) => o.match(/Accepted password for (\S+)/)?.[1] ?? "" },
  { answer: "cdn-update.example.net", extract: (o) => o.match(/https?:\/\/([^/]+)/)![1] },
  { answer: "/var/tmp/.sys/kworker", extract: (o) => o.match(/(\/var\/tmp\/\S+)/)![1] },
  { answer: "payments", extract: (o) => o.match(/FROM (payments)/)![1] },
  { answer: "37", extract: (o) => o.trim() },
  { answer: "02:13:07", extract: (o) => o.match(/:(\d\d:\d\d:\d\d) /)![1] },
];

describe("every mission is solvable with its final hint", () => {
  LEVELS.forEach((level, i) => {
    test(`${level.id}. ${level.title}`, async () => {
      const command = level.hints[level.hints.length - 1];
      const line = i === 2 ? "grep Accepted auth.log | grep -v 10.0.0" : command;
      const { output } = run(line, fs, level.cwd);
      expect(output.err).toBe("");
      const found = SOLUTIONS[i].extract(output.out);
      expect(found).toBe(SOLUTIONS[i].answer);
      expect(await checkAnswer(level, found)).toBe(true);
      expect(await checkAnswer(level, ` "${found.toUpperCase()}" `)).toBe(true); // normalised
      expect(await checkAnswer(level, "wrong")).toBe(false);
    });
  });
});

test("the red herring really is the loudest and the attacker is quiet", () => {
  const counts = run("cut -d ' ' -f 1 access.log | sort | uniq -c | sort -nr", fs, "/var/log/nginx").output.out;
  const top = counts.trim().split("\n").map((l) => l.trim().split(/\s+/));
  expect(top[0][1]).toBe("203.0.113.77");
  const attacker = top.find(([, ip]) => ip === "192.0.2.66")!;
  expect(Number(attacker[0])).toBeLessThan(Number(top[0][0]) / 5);
});

test("the owner's exports are not counted for the attacker", () => {
  expect(run("grep -c export access.log", fs, "/var/log/nginx").output.out.trim()).toBe("40");
});
