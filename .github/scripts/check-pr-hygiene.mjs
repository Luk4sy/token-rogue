import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MAX_BYTES = 20 * 1024 * 1024;
const VIDEO_RE = /\.(mp4|mov)$/i;
const ZERO_SHA_RE = /^0+$/;

function run(cmd, args, input) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
}

function ghJson(endpoint, paginate = false) {
  const args = ["api"];
  if (paginate) args.push("--paginate", "--slurp");
  args.push(endpoint);
  const out = run("gh", args);
  const parsed = JSON.parse(out);
  return paginate ? (Array.isArray(parsed) ? parsed.flat() : []) : parsed;
}

/**
 * 解析 `git diff-tree --no-commit-id -r --raw -z`（支持普通提交、根提交与多父合并提交 `-c`）
 */
export function parseRawDiffZ(rawOutput) {
  const entries = [];
  if (!rawOutput) return entries;

  const tokens = rawOutput.split("\0");
  let i = 0;
  while (i < tokens.length) {
    const header = tokens[i++];
    if (!header) continue;

    if (header.startsWith("::")) {
      // 多父合并提交（-c --raw -z）：::<m1> <m2> ... <mNew> <sha1> <sha2> ... <shaNew> <status>
      const colonCount = header.match(/^:+/)?.[0].length ?? 2;
      const fields = header.slice(colonCount).trim().split(/\s+/);
      const newMode = fields[colonCount] ?? "";
      const newSha = fields[colonCount * 2 + 1] ?? "";
      const status = fields[colonCount * 2 + 2] ?? "";
      const path = tokens[i++] ?? "";
      entries.push({
        isMerge: true,
        status,
        oldMode: "",
        newMode,
        oldSha: "",
        newSha,
        oldPath: "",
        newPath: path,
      });
      continue;
    }

    if (header.startsWith(":")) {
      // 普通/根提交（--raw -z -M100%）：:<oldMode> <newMode> <oldSha> <newSha> <status>
      const fields = header.slice(1).trim().split(/\s+/);
      const [oldMode = "", newMode = "", oldSha = "", newSha = "", status = ""] = fields;
      if (status.startsWith("R") || status.startsWith("C")) {
        const oldPath = tokens[i++] ?? "";
        const newPath = tokens[i++] ?? "";
        entries.push({
          isMerge: false,
          status,
          oldMode,
          newMode,
          oldSha,
          newSha,
          oldPath,
          newPath,
        });
      } else {
        const path = tokens[i++] ?? "";
        entries.push({
          isMerge: false,
          status,
          oldMode,
          newMode,
          oldSha,
          newSha,
          oldPath: "",
          newPath: path,
        });
      }
    }
  }
  return entries;
}

/**
 * 判断某条变更是否属于「内容完全未变的纯重命名移入 archive/」
 */
export function isPureUnchangedArchiveRename(entry) {
  return (
    !entry.isMerge &&
    entry.status === "R100" &&
    Boolean(entry.oldSha) &&
    !ZERO_SHA_RE.test(entry.oldSha) &&
    entry.oldSha === entry.newSha &&
    entry.newPath.startsWith("archive/")
  );
}

/**
 * 检查单批提交记录（允许注入 getCommitEntries / getBlobSizes 以便本地单元测试）
 */
export function evaluateCommits(commitShas, { getCommitEntries, getBlobSizes }) {
  const errors = [];
  const sizeChecks = [];
  let totalEntriesChecked = 0;

  for (const commitSha of commitShas) {
    const shortSha = commitSha.slice(0, 7);
    const entries = getCommitEntries(commitSha);

    for (const entry of entries) {
      // 删除操作（普通提交 D，或合并提交删除后 newSha 全 0）无需检查
      if (entry.status === "D" || ZERO_SHA_RE.test(entry.newSha)) continue;
      // 跳过 gitlink 子模块
      if (entry.newMode === "160000") continue;

      totalEntriesChecked++;
      const pureArchiveRename = isPureUnchangedArchiveRename(entry);

      // 1. 验收录屏拦截：仅豁免将历史已跟踪的 .mp4/.mov 以完全未变内容原样移入 archive/
      if (VIDEO_RE.test(entry.newPath)) {
        const exemptVideoArchive = pureArchiveRename && VIDEO_RE.test(entry.oldPath);
        if (!exemptVideoArchive) {
          errors.push(
            `提交 ${shortSha} 禁止新增或修改验收录屏（.mp4/.mov）：${entry.newPath}\n` +
              `  → 请勿将录屏提交进 Git（即使后续提交删除仍会留在历史中）；请改用 PR 评论附件或外链，并清理本 PR 分支提交历史。`,
          );
        }
      }

      // 2. 超 20 MB 单文件拦截：仅豁免内容完全未变的纯重命名移入 archive/
      if (!pureArchiveRename) {
        sizeChecks.push({ commitSha, shortSha, path: entry.newPath, blobSha: entry.newSha });
      }
    }
  }

  if (sizeChecks.length > 0) {
    const uniqueShas = [...new Set(sizeChecks.map((item) => item.blobSha))];
    const sizeMap = getBlobSizes(uniqueShas);
    for (const item of sizeChecks) {
      const size = sizeMap.get(item.blobSha);
      if (typeof size !== "number") {
        errors.push(`提交 ${item.shortSha} 无法读取对象大小：${item.path}（blob ${item.blobSha}）`);
        continue;
      }
      if (size > MAX_BYTES) {
        const sizeMb = (size / (1024 * 1024)).toFixed(2);
        errors.push(
          `提交 ${item.shortSha} 引入超过 20 MB 单文件：${item.path}（${sizeMb} MB）\n` +
            `  → 即使后续提交删除或放入 archive/ 也会永久增大仓库体积，请压缩/移出并重写本 PR 分支历史。`,
        );
      }
    }
  }

  return { errors, totalEntriesChecked };
}

function getCommitEntriesFromGit(commitSha) {
  const parentsLine = run("git", ["rev-list", "--parents", "-n", "1", commitSha]).trim();
  const parts = parentsLine.split(/\s+/);
  const parents = parts.slice(1);

  for (const parentSha of parents) {
    try {
      run("git", ["cat-file", "-e", `${parentSha}^{commit}`]);
    } catch {
      throw new Error(
        `缺少提交 ${commitSha.slice(0, 7)} 的父提交 ${parentSha.slice(0, 7)}，无法完成逐提交门禁检查，请检查浅克隆深度。`,
      );
    }
  }

  let raw = "";
  if (parents.length === 0) {
    raw = run("git", ["diff-tree", "--root", "--no-commit-id", "-r", "--raw", "-z", commitSha]);
  } else if (parents.length === 1) {
    raw = run("git", [
      "diff-tree",
      "--no-commit-id",
      "-r",
      "--raw",
      "-z",
      "-M100%",
      parents[0],
      commitSha,
    ]);
  } else {
    // 合并提交：-c 仅列出相对所有父提交均发生变化的文件（如冲突解决或手工塞入的新内容）
    raw = run("git", ["diff-tree", "--no-commit-id", "-r", "-c", "--raw", "-z", commitSha]);
  }
  return parseRawDiffZ(raw);
}

function getBlobSizesFromGit(blobShas) {
  const map = new Map();
  if (blobShas.length === 0) return map;

  const out = run(
    "git",
    ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
    `${blobShas.join("\n")}\n`,
  );

  for (const line of out.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [sha, type, sizeStr] = trimmed.split(/\s+/);
    if (sha && type === "blob" && sizeStr !== undefined) {
      map.set(sha, Number(sizeStr));
    }
  }
  return map;
}

function main() {
  const repo = process.env.REPO;
  const prNumber = process.env.PR_NUMBER;
  const expectedHeadSha = process.env.EXPECTED_HEAD_SHA;

  if (!repo || !prNumber || !expectedHeadSha) {
    console.error("❌ 缺少必要环境变量（REPO / PR_NUMBER / EXPECTED_HEAD_SHA）。");
    process.exit(1);
  }

  // 1. 拉取 PR 元信息并校验 HEAD 一致性
  const pr = ghJson(`repos/${repo}/pulls/${prNumber}`);
  const actualHeadSha = pr?.head?.sha;
  if (actualHeadSha !== expectedHeadSha) {
    console.error(
      `❌ PR HEAD 已发生变化（触发 SHA：${expectedHeadSha}，当前 PR HEAD：${actualHeadSha}），已中止旧检查，请等待最新一次 CI 运行。`,
    );
    process.exit(1);
  }

  // 2. 校验 PR 净变更文件数与分页拉取条数一致（防范 GitHub API 3000 文件截断漏检）
  const expectedChangedFiles = Number(pr.changed_files ?? 0);
  const prFiles = ghJson(`repos/${repo}/pulls/${prNumber}/files?per_page=100`, true);
  if (prFiles.length !== expectedChangedFiles) {
    console.error(
      `❌ PR 变更文件数与 API 分页结果不一致（PR 声明 ${expectedChangedFiles} 个，实际拉取 ${prFiles.length} 个），可能触发 GitHub 3000 文件截断限制，请拆分 PR 后重试。`,
    );
    process.exit(1);
  }

  // 3. 校验 PR 提交总数与分页拉取条数一致（防范 GitHub API 250 提交截断漏检）
  const expectedCommits = Number(pr.commits ?? 0);
  const prCommits = ghJson(`repos/${repo}/pulls/${prNumber}/commits?per_page=100`, true);
  if (prCommits.length !== expectedCommits) {
    console.error(
      `❌ PR 提交数与 API 分页结果不一致（PR 声明 ${expectedCommits} 个，实际拉取 ${prCommits.length} 个），可能触发 GitHub 250 提交截断限制，请合并/整理提交后重试。`,
    );
    process.exit(1);
  }

  if (expectedCommits === 0) {
    console.log("✅ 仓库门禁通过：本次 PR 无新增提交。");
    return;
  }

  // 4. 仅按需浅拉取本 PR 的提交及直接父提交（使用 blob:none 避免下载全仓数百 MB 历史资产）
  const fetchDepth = expectedCommits + 1;
  run("git", [
    "fetch",
    "--no-tags",
    "--filter=blob:none",
    `--depth=${fetchDepth}`,
    "origin",
    `refs/pull/${prNumber}/head`,
  ]);

  const fetchedHeadSha = run("git", ["rev-parse", "FETCH_HEAD"]).trim();
  if (fetchedHeadSha !== expectedHeadSha) {
    console.error(
      `❌ 拉取到的 refs/pull/${prNumber}/head（${fetchedHeadSha}）与本次 CI 目标 HEAD（${expectedHeadSha}）不一致，请等待最新一次 CI 运行。`,
    );
    process.exit(1);
  }

  // 5. 逐提交检查所有新增/修改文件（防「先加后删」夹带与 archive/ 绕过）
  const commitShas = prCommits.map((c) => c.sha);
  for (const sha of commitShas) {
    try {
      run("git", ["cat-file", "-e", `${sha}^{commit}`]);
    } catch {
      console.error(`❌ 浅拉取结果缺少提交 ${sha}，无法保证全量逐提交检查。`);
      process.exit(1);
    }
  }

  const { errors, totalEntriesChecked } = evaluateCommits(commitShas, {
    getCommitEntries: getCommitEntriesFromGit,
    getBlobSizes: getBlobSizesFromGit,
  });

  if (errors.length > 0) {
    console.error("❌ 仓库体积与录屏门禁未通过：\n");
    for (const msg of errors) {
      console.error(`- ${msg}`);
    }
    process.exit(1);
  }

  console.log(
    `✅ 仓库门禁通过：已校验 HEAD（${expectedHeadSha.slice(0, 7)}）、${expectedChangedFiles} 个净变更文件及全部 ${expectedCommits} 个提交（共 ${totalEntriesChecked} 条文件变更），无超 20 MB 单文件或违规 .mp4/.mov 录屏。`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
