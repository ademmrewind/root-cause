import { defineConfig } from "vitest/config";

// Served from https://ademmrewind.github.io/root-cause/
export default defineConfig({
  base: "/root-cause/",
  test: { environment: "node" },
});
