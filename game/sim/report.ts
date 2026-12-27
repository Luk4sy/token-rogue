import { bots, type Bot, type Policy } from "./bots";
import type { Run } from "./run";
const gold = [
  [75, 95],
  [95, 135],
  [140, 200],
  [170, 250],
] as const;
const hit = [
  [0, 0.5],
  [0.5, 1.5],
  [0.8, 2.5],
  [2, 4.5],
  [4, 7],
] as const;
const hp = [
  [90, 100],
  [80, 100],
  [75, 95],
  [55, 80],
  [40, 65],
] as const;
const clear = [
  [95, 100],
  [95, 100],
  [95, 100],
  [88, 100],
  [70, 90],
] as const;
const victory = {
  dodge: [70, 92],
  walk: [70, 88],
  normal: [50, 70],
  newbie: [25, 40],
} as const;
type Range = readonly [number, number];
const fmt = (n: number) => (Number.isFinite(n) ? String(+n.toFixed(2)) : "—");
function rate(n: number, base: number) {
  return (n * 100) / base;
}
function check(v: number, range?: Range) {
  if (!range || !Number.isFinite(v)) return "";
  return v < range[0] ? " ↓" : v > range[1] ? " ↑" : " ✓";
}
function metric(v: number, range?: Range) {
  return fmt(v) + check(v, range);
}
function quantile(values: number[], q: number) {
  const x = (values.length - 1) * q,
    lo = values[Math.floor(x)]!,
    hi = values[Math.ceil(x)]!;
  return lo + (hi - lo) * (x % 1);
}
function triple(values: number[], range?: Range, min10?: number) {
  if (!values.length) return "—";
  values.sort((a, b) => a - b);
  return [
    metric(
      quantile(values, 0.1),
      min10 === undefined ? undefined : [min10, Infinity],
    ),
    metric(quantile(values, 0.5), range),
    fmt(quantile(values, 0.9)),
  ].join(" / ");
}
function percentage(n: number, range: Range) {
  return Number.isFinite(n) ? fmt(n) + "%" + check(n, range) : "—";
}
export function summarize(bot: Bot, policy: Policy, runs: Run[]) {
  const count = runs.length;
  const wave = (n: number) =>
    runs.flatMap((r) => (r[n - 1] ? [r[n - 1]!] : []));
  const win = rate(wave(5).filter((w) => w.clear).length, count);
  const lines = [
    "### " +
      bots[bot].name +
      " · " +
      (policy === "merge" ? "优先合并" : "优先属性"),
    "",
    "整局通关率 " +
      percentage(win, victory[bot]) +
      "。" +
      (bot === "newbie"
        ? "到达第 3 波 " +
          percentage(rate(wave(3).length, count), [90, 100]) +
          "，到达第 4 波 " +
          percentage(rate(wave(4).length, count), [80, 100]) +
          "。"
        : ""),
    "",
    "| 波 | 参战局数 | 过波率 % | 受伤均次 | 受伤次数 | 过波余血 % | 金币 | 杂兵击杀率 % |",
    "|---|---:|---:|---:|---|---|---|---|",
  ];
  for (let i = 0; i < 5; i++) {
    const all = wave(i + 1),
      passed = all.filter((w) => w.clear);
    const avg = all.reduce((n, w) => n + w.hits, 0) / all.length;
    lines.push(
      "| " +
        [
          i + 1,
          all.length,
          metric(
            rate(passed.length, all.length),
            bot === "walk"
              ? clear[i]
              : bot === "newbie" && i === 3
                ? [55, 100]
                : bot === "dodge" && i === 0
                  ? [95, 100]
                  : undefined,
          ),
          metric(avg, bot === "dodge" ? hit[i] : undefined),
          triple(all.map((w) => w.hits)),
          triple(
            passed.map((w) => w.hp),
            bot === "dodge" ? hp[i] : undefined,
          ),
          triple(
            all.map((w) => w.gold),
            gold[i],
          ),
          triple(
            all.map((w) => w.kill),
            [75, 95],
          ),
        ].join(" | ") +
        " |",
    );
  }
  const fourth = wave(4).filter((w) => w.clear),
    fifth = wave(5);
  const grok = wave(4)
    .map((w) => w.first)
    .filter(Boolean);
  const first = fifth.map((w) => w.first).filter(Boolean),
    both = fifth.map((w) => w.last).filter(Boolean);
  lines.push(
    "",
    "- Grok 击杀耗时（" +
      grok.length +
      " 局） " +
      triple(grok, [11, 20], 7.2) +
      " 秒。第 4 波过波者中击杀率 " +
      percentage(
        rate(fourth.filter((w) => w.first).length, fourth.length),
        [70, 100],
      ) +
      "。",
    "- 双子首杀（" +
      first.length +
      " 局） " +
      triple(first, bot === "newbie" ? undefined : [14, 22]) +
      " 秒，全灭（" +
      both.length +
      " 局） " +
      triple(both, bot === "newbie" ? undefined : [18, 30]) +
      " 秒。",
    "- 第 4 波结算时武器数 " +
      triple(
        fourth.map((w) => w.slots),
        [5, 6],
      ) +
      "，最高阶 " +
      triple(fourth.map((w) => w.top)) +
      "，紫阶及以上占比 " +
      percentage(
        rate(fourth.filter((w) => w.top >= 3).length, fourth.length),
        [80, 100],
      ) +
      "。",
    "- 第 4 波购物后武器数 " +
      triple(fourth.map((w) => w.afterSlots)) +
      "，最高阶 " +
      triple(fourth.map((w) => w.afterTop)) +
      "，紫阶及以上占比 " +
      fmt(rate(fourth.filter((w) => w.afterTop >= 3).length, fourth.length)) +
      "%。",
    "",
  );
  return lines.join("\n");
}
