#!/bin/zsh
# 双击开始试玩。关掉这个窗口游戏就停。

fail() {
  echo
  echo "❌ $1"
  echo "按回车键关闭。"
  read -r
  exit 1
}

cd "${0:A:h}/game" || fail "找不到 game 文件夹，请不要单独移动这个文件。"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
command -v npm >/dev/null || fail "这台电脑没有安装 Node.js，请先到 https://nodejs.org 安装。"

for file in package.json package-lock.json; do
  [[ -f $file ]] || fail "游戏文件不完整，缺少 game/$file。请重新获取完整的项目文件夹。"
done

# 没装过依赖，或依赖清单有更新时才安装
if [[ ! -x node_modules/.bin/vite || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo "正在安装依赖，第一次需要等一会儿……"
  # 构建工具属于开发依赖，NODE_ENV=production 时默认不装，要明确带上
  HTTPS_PROXY=http://127.0.0.1:7890 HTTP_PROXY=http://127.0.0.1:7890 npm ci --include=dev --no-audit --no-fund \
    || fail "安装依赖失败，原因见上面的文字。如果是网络错误，请确认代理（127.0.0.1:7890）已打开再重试；其他错误请发给主程。"
fi

echo "正在准备游戏……"
npm run --silent build -- --logLevel error || fail "游戏打包失败，请把上面的文字发给主程。"

echo
echo "✅ 浏览器会自动打开。没有打开的话，请手动打开下面 Local 后面的地址。"
echo "   玩完直接关掉这个窗口就行；如果问要不要终止进程，选「终止」。"
# 端口被占时 vite 会自动换下一个；exec 让关窗口的信号直接送到服务进程
exec node_modules/.bin/vite preview --port 4173 --open
