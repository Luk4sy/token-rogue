import { bots, type Bot, type Policy } from "./bots";
import { play } from "./run";
const args = process.argv.slice(2);
const value = (flag: string, fallback: string) =>
  args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback;
const seeds = Number(value("--seeds", "1000"));
const config = value("--config", "all");
const choices = (Object.keys(bots) as Bot[]).flatMap((bot) =>
  (["merge", "stats"] as Policy[]).map((policy) => ({ bot, policy })),
);
const selected = choices.filter(
  ({ bot, policy }) => config === "all" || config === bot + "-" + policy,
);
if (
  !Number.isInteger(seeds) ||
  seeds < 1 ||
  seeds > 2 ** 32 ||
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
  if (args.includes("--raw"))
    console.log(JSON.stringify({ bot, policy, rows }));
  else {
    const { summarize } = await import("./report");
    console.log(summarize(bot, policy, rows));
  }
}
