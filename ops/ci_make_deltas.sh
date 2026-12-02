#!/usr/bin/env bash
# CI：为新 APK 生成对「最近几个已发布 build」的 bsdiff 增量包，并更新基线仓库。
#
# 用法：ops/ci_make_deltas.sh <新APK路径> <新versionCode>
# 产物（都在 ./delta/out/）：
#   patch-<旧>-<新>.bsdiff           差分包（已用系统 bspatch 回放并逐字节比对）
#   patches.github.json              [{fromVersionCode,url(GitHub 绝对地址),sha256,size}, …]，新→旧
#   patches.server.json              同上，url 为裸文件名（自家服务器目录相对地址）
#
# 基线从哪来：
#   1. GitHub 预发布 `flutter-history` 里的 MuseChat-<code>.apk（每次 CI 把新包传上去，保留最近 KEEP 个）；
#   2. 首次 / 基线缺失时：当前 `flutter-preview` 里的 APK（按 version.json 的 versionCode 命名）；
#   3. 自家服务器 version.json 指向的 APK（服务器上手动发布过、GitHub 上已经没有的那版），验 sha256。
# 都是用户手机上实际装过的同一份字节，所以 bspatch(本机 sourceDir, patch) 能精确还原新包。
set -euo pipefail

NEW_APK="$1"
NEW_CODE="$2"
REPO="${GITHUB_REPOSITORY:-YunChi001/muse-chat}"
MAX_BASES="${MAX_BASES:-4}"          # 最多给几个旧版本出差分
MAX_RATIO="${MAX_RATIO:-70}"         # 差分超过全量的这个百分比就不发（不划算）
SERVER_BASE="${SERVER_BASE:-http://39.107.40.172:8090/muse-releases/}"

mkdir -p delta/hist delta/out delta/boot
gh release download flutter-history -R "$REPO" -D delta/hist -p 'MuseChat-*.apk' --skip-existing 2>/dev/null || true

if ! ls delta/hist/MuseChat-*.apk >/dev/null 2>&1; then
  echo "基线仓库为空：从当前 flutter-preview 取上一版"
  if gh release download flutter-preview -R "$REPO" -D delta/boot -p 'MuseChat-flutter-preview.apk' -p 'version.json' 2>/dev/null; then
    PREV_CODE=$(jq -r '.versionCode // empty' delta/boot/version.json || true)
    if [ -n "$PREV_CODE" ] && [ -f delta/boot/MuseChat-flutter-preview.apk ]; then
      mv delta/boot/MuseChat-flutter-preview.apk "delta/hist/MuseChat-${PREV_CODE}.apk"
    fi
  fi
fi

# 自家服务器上的那一版（可能 GitHub 已没有）
if ! curl -fsS -m 15 "${SERVER_BASE}version.json" -o delta/boot/server.json 2>/dev/null; then
  echo "自家服务器 version.json 取不到（CI 到国内服务器常超时），跳过服务器基线"
else
  S_CODE=$(jq -r '.versionCode // empty' delta/boot/server.json || true)
  S_APK=$(jq -r '.apk // empty' delta/boot/server.json || true)
  S_SHA=$(jq -r '.apkSha256 // empty' delta/boot/server.json || true)
  echo "自家服务器当前 build：${S_CODE:-?}"
  if [ -n "$S_CODE" ] && [ -n "$S_APK" ] && [ -n "$S_SHA" ] && [ "$S_CODE" -lt "$NEW_CODE" ] && [ ! -f "delta/hist/MuseChat-${S_CODE}.apk" ]; then
    case "$S_APK" in http*) S_URL="$S_APK" ;; *) S_URL="${SERVER_BASE}${S_APK}" ;; esac
    if curl -fsS -m 240 "$S_URL" -o "delta/boot/s.apk" 2>/dev/null && [ "$(sha256sum delta/boot/s.apk | cut -d' ' -f1)" = "$S_SHA" ]; then
      mv delta/boot/s.apk "delta/hist/MuseChat-${S_CODE}.apk"
      echo "服务器基线 build ${S_CODE} 已加入"
    else
      echo "服务器基线 build ${S_CODE} 下载或校验失败，跳过"
    fi
  fi
fi

if ! command -v bsdiff >/dev/null; then
  sudo apt-get install -y -qq bsdiff >/dev/null
fi

NEW_SHA=$(sha256sum "$NEW_APK" | cut -d' ' -f1)
NEW_SIZE=$(stat -c %s "$NEW_APK")
BASES=$(ls delta/hist/MuseChat-*.apk 2>/dev/null | sed -E 's/.*MuseChat-([0-9]+)\.apk/\1/' | sort -rn | awk -v n="$NEW_CODE" '$1 < n' | head -n "$MAX_BASES" || true)
echo "新包 build ${NEW_CODE}（${NEW_SIZE} 字节，sha256 ${NEW_SHA}）；基线：${BASES:-无}"

pids=()
for code in $BASES; do
  ( bsdiff "delta/hist/MuseChat-${code}.apk" "$NEW_APK" "delta/out/patch-${code}-${NEW_CODE}.bsdiff" ) &
  pids+=($!)
done
for p in "${pids[@]:-}"; do [ -n "$p" ] && { wait "$p" || true; }; done

echo '[]' > delta/out/patches.github.json
echo '[]' > delta/out/patches.server.json
for code in $BASES; do
  P="delta/out/patch-${code}-${NEW_CODE}.bsdiff"
  [ -f "$P" ] || { echo "build ${code}：bsdiff 没产出，跳过"; continue; }
  # 回放校验：bspatch(旧, 差分) 必须逐字节等于新包
  bspatch "delta/hist/MuseChat-${code}.apk" delta/out/replay.apk "$P"
  if ! cmp -s delta/out/replay.apk "$NEW_APK"; then
    echo "build ${code}：回放结果与新包不一致，丢弃"; rm -f "$P"; continue
  fi
  rm -f delta/out/replay.apk
  SIZE=$(stat -c %s "$P")
  if [ $((SIZE * 100)) -gt $((NEW_SIZE * MAX_RATIO)) ]; then
    echo "build ${code}：差分 ${SIZE} 字节超过全量 ${MAX_RATIO}%，不发"; rm -f "$P"; continue
  fi
  SHA=$(sha256sum "$P" | cut -d' ' -f1)
  NAME=$(basename "$P")
  URL="https://github.com/${REPO}/releases/download/flutter-preview/${NAME}"
  jq --argjson f "$code" --arg u "$URL" --arg s "$SHA" --argjson z "$SIZE" \
    '. + [{fromVersionCode:$f, url:$u, sha256:$s, size:$z}]' delta/out/patches.github.json > delta/out/t && mv delta/out/t delta/out/patches.github.json
  jq --argjson f "$code" --arg u "$NAME" --arg s "$SHA" --argjson z "$SIZE" \
    '. + [{fromVersionCode:$f, url:$u, sha256:$s, size:$z}]' delta/out/patches.server.json > delta/out/t && mv delta/out/t delta/out/patches.server.json
  echo "build ${code} → ${NEW_CODE}：差分 ${SIZE} 字节（全量的 $((SIZE * 100 / NEW_SIZE))%）"
done
echo "NEW_SHA=${NEW_SHA}" >> "${GITHUB_ENV:-/dev/null}"
echo "NEW_SIZE=${NEW_SIZE}" >> "${GITHUB_ENV:-/dev/null}"
cat delta/out/patches.github.json
