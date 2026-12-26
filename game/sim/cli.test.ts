import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it.each(["--seed", "--unknown", "extra"])("拒绝未知模拟参数 %s", (arg) => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "sim/index.ts",
      "--seeds",
      "1",
      "--config",
      "wave1",
      arg,
    ],
    { encoding: "utf8", timeout: 4000 },
  );
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(arg);
  expect(result.stdout).toBe("");
});

it("批处理拒绝多余参数", () => {
  const result = spawnSync("bash", ["sim/all.sh", "1", "--unknown"], {
    encoding: "utf8",
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("用法");
  expect(result.stdout).toBe("");
});
