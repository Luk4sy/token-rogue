import { bots, type Bot, type Policy } from "./bots";
import { play } from "./run";
const args = process.argv.slice(2);
let seeds = 1000;
let config = "all";
let raw = false;
for (let i = 0; i < args.length; i++) {
  const flag = args[i];
  if (flag === "--raw") {
    raw = true;
    continue;
  }
  if (flag !== "--seeds" && flag !== "--config")
    throw Error("未知模拟参数 " + flag);
  const value = args[++i];
  if (!value || value.startsWith("--")) throw Error(flag + " 缺少参数值");
  if (flag === "--seeds") seeds = Number(value);
  else config = value;
}
const choices = (Object.keys(bots) as Bot[]).flatMap((bot) =>
  (["merge", "stats"] as Policy[]).map((policy) => ({ bot, policy })),
);
const selected = choices.filter(
  ({ bot, policy }) => config === "all" || config === bot + "-" + policy,
);
if (
  !Number.isInteger(seeds) ||
  seeds < 1 ||
  seeds >= 2 ** 32 ||
  (!selected.length && config !== "wave1")
)
  throw Error("用法：npm run sim -- --seeds 1000 --config dodge-merge");
if (config === "wave1") {
  const { regression } = await import("./greybox");
  regression(seeds);
}
for (const { bot, policy } of selected) {
  const rows = Array.from({ length: seeds }, (_, seed) =>
    play(seed, bot, policy),
  );
  if (raw) console.log(JSON.stringify({ bot, policy, rows }));
  else {
    const { summarize } = await import("./report");
    console.log(summarize(bot, policy, rows));
  }
}
