import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";

function run(files: Record<string, string>) {
  const cwd = mkdtempSync(join(tmpdir(), "ai-rogue-boundaries-"));
  try {
    for (const [file, code] of Object.entries(files)) {
      const target = join(cwd, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, code);
    }
    return spawnSync(process.execPath, [resolve("scripts/check-boundaries.mjs")], {
      cwd, encoding: "utf8",
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("允许目录内引用、公共入口和测试导入，忽略注释与字符串", () => {
  const result = run({
    "src/engine/a.ts": 'import "./b"; // Math.random()\nconst label = "document Date"; Math.max(Math.PI, 1);',
    "src/engine/b.test.ts": 'import "../data"; import "vitest";',
    "src/ui/view.tsx": 'import "react"; import type { GameUiProps } from "../contract/types";',
    "src/app/main.tsx": 'import "../ui";',
    "sim/run.ts": 'import "../src/data/index.ts"; import "../src/engine";',
  });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
});

test("拒绝跨层依赖、绕开入口和禁用 API，测试文件仍受 API 限制", () => {
  const files = {
    "src/render/a.ts": 'import "../engine";',
    "src/audio/a.ts": 'export * from "../ui";',
    "src/ui/a.tsx": 'import("../data");',
    "src/engine/a.ts": 'import type { X } from "../data";',
    "src/data/a.ts": 'require("react");',
    "src/contract/a.ts": 'import "./b";',
    "src/app/main.tsx": 'import "../render/internal";',
    "sim/a.ts": 'import "../src/engine/rng";',
    "sim/b.ts": 'Math["random"]();',
    "src/data/b.ts": "Date.now();",
    "src/engine/b.test.ts": "Math.random();",
    "src/engine/c.ts": "const m = Math; m.random();",
    "src/engine/d.ts": "const { random: r } = Math; r();",
    "src/engine/e.ts": 'const k = "ran" + "dom"; Math[k]();',
    "src/engine/f.ts": "((m) => m.random())(Math);",
    "src/engine/g.ts": "let m; m = Math;",
  };
  const result = run(files);
  expect(result.status).toBe(1);
  for (const file of Object.keys(files)) expect(result.stderr).toContain(file + ":1:");
});
