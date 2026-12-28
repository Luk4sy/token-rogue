import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    // 云端 2 核并发下千种子/长模拟单测（如 battle.test.ts 约 4.9s）易贴近默认 5s 上限
    testTimeout: 15_000,
  },
});
