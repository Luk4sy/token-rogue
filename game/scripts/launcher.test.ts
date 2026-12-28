import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";

const LAUNCHER = fileURLToPath(new URL("../../开始试玩.command", import.meta.url));
const ZSH = existsSync("/bin/zsh") ? "/bin/zsh" : "zsh";
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "试玩 启动器-"));
  mkdirSync(join(root, "game"));
  mkdirSync(join(root, "bin"));
  copyFileSync(LAUNCHER, join(root, "run.command"));
  // 假 npm：记下参数；安装时放一个假 vite，好让脚本走到最后
  const npm = join(root, "bin/npm");
  writeFileSync(npm, `#!/bin/sh
echo "$*" >> "${root}/npm.log"
[ -n "$NPM_FAIL" ] && exit 1
mkdir -p node_modules/.bin
printf '#!/bin/sh\\necho "vite $*"\\n' > node_modules/.bin/vite
chmod +x node_modules/.bin/vite
`);
  chmodSync(npm, 0o755);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function launch(env: Record<string, string> = {}) {
  try {
    const out = execFileSync(ZSH, ["-f", join(root, "run.command")], {
      encoding: "utf8", input: "\n",
      env: { ...process.env, PATH: `${join(root, "bin")}:/usr/bin:/bin`, ...env },
    });
    return { code: 0, out };
  } catch (error) {
    const e = error as { status: number | null; stdout: string };
    if (e.status === null) throw error;
    return { code: e.status, out: e.stdout };
  }
}
const addFiles = (...names: string[]) => names.forEach((n) => writeFileSync(join(root, "game", n), "{}"));

test("NODE_ENV=production 时也安装构建工具，并启动预览", () => {
  addFiles("package.json", "package-lock.json");
  const { code, out } = launch({ NODE_ENV: "production" });
  expect(code).toBe(0);
  expect(out).toContain("vite preview");
  expect(readFileSync(join(root, "npm.log"), "utf8")).toMatch(/^ci --include=dev /);
});

test.each([
  ["package.json", "package-lock.json"],
  ["package-lock.json", "package.json"],
])("缺 %s 时直接说明缺什么，不去安装，也不提代理", (missing, present) => {
  addFiles(present);
  const { code, out } = launch();
  expect(code).toBe(1);
  expect(out).toContain(`缺少 game/${missing}`);
  expect(out).not.toMatch(/代理|正在安装/);
});

test("安装失败时停下，并提示看报错和检查代理", () => {
  addFiles("package.json", "package-lock.json");
  const { code, out } = launch({ NPM_FAIL: "1" });
  expect(code).toBe(1);
  expect(out).toContain("安装依赖失败，原因见上面的文字");
  expect(out).not.toContain("正在准备游戏");
});
