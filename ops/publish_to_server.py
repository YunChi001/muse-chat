#!/usr/bin/env python3
"""把 muse-chat Flutter 版发布到自家服务器，并（有上一版时）生成 bsdiff 增量包。

用法：
    python3 ops/publish_to_server.py \
        --apk MuseChat-flutter-v2.0.0-abc1234.apk \
        --old-apk MuseChat-flutter-v2.0.0-prev.apk \
        --notes "• 修复滚动卡顿" \
        [--version-code 20010] [--old-version-code 20009] \
        [--version-name 2.0.0] [--commit abc1234] [--skip-upload]

做的事：
    1. 算新 APK 的 sha256 / size；versionCode / versionName 缺省用 aapt(2) 解析；
    2. 给了 --old-apk 时生成 bsdiff 差分包（系统 bsdiff 或 python 的 bsdiff4，
       两样都没有 → 明确报错退出，绝不悄悄只发全量）；
    3. 在 --out-dir 里写好 version.json（字段与客户端 updater.dart 的解析对应：
       apk 用裸文件名、客户端按服务器目录拼绝对地址）；
    4. scp 上传到 star2 的 muse-releases 目录——顺序有讲究：先传 APK 与差分包，
       version.json 最后传，免得客户端读到指向不存在文件的清单；
    5. curl 公网回读 version.json，逐字段核对（versionCode / apkSha256 / apkSize /
       patch.sha256）才算发布成功。

引导顺序（重要，别搞反）：
    第一版带差分能力的客户端（本轮改动合入后的构建）还没有装到机主手机上，
    它本身仍要走 GitHub flutter-preview 全量装一次；从它之后的版本起，
    客户端才会读服务器 version.json、走「增量优先、失败回退全量」。
    所以本脚本与 GitHub 发布并行保留，不要停掉 CI 的 flutter-preview 发布。

目标目录：star2:/opt/star2/yushang/pb_public/muse-releases/
公网地址：http://39.107.40.172:8090/muse-releases/（与客户端 kServerBaseUrl 一致）
SSH 走 ~/.ssh/config 里的 star2 别名。
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request

DEFAULT_HOST = "star2"
DEFAULT_REMOTE_DIR = "/opt/star2/yushang/pb_public/muse-releases"
DEFAULT_BASE_URL = "http://39.107.40.172:8090/muse-releases/"


def die(msg: str) -> "SystemExit":
    return SystemExit(f"错误：{msg}")


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def find_aapt() -> str | None:
    for name in ("aapt2", "aapt"):
        p = shutil.which(name)
        if p:
            return p
    home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if home:
        import glob

        cands = sorted(glob.glob(os.path.join(home, "build-tools", "*", "aapt2")))
        if cands:
            return cands[-1]
    return None


def aapt_badging(apk: str) -> tuple[int | None, str | None]:
    """用 aapt(2) dump badging 解析 (versionCode, versionName)；工具缺失返回 (None, None)。"""
    aapt = find_aapt()
    if not aapt:
        return None, None
    out = subprocess.run([aapt, "dump", "badging", apk], capture_output=True, text=True)
    if out.returncode != 0:
        raise die(f"aapt 解析 {apk} 失败：{out.stderr.strip()[:200]}")
    first = out.stdout.splitlines()[0] if out.stdout else ""
    code = re.search(r"versionCode='(\d+)'", first)
    name = re.search(r"versionName='([^']*)'", first)
    return (int(code.group(1)) if code else None, name.group(1) if name else None)


def make_patch(old_apk: str, new_apk: str, patch_path: str) -> None:
    """生成 bsdiff 差分包：优先系统 bsdiff，其次 python bsdiff4，都没有明确报错。"""
    exe = shutil.which("bsdiff")
    if exe:
        r = subprocess.run([exe, old_apk, new_apk, patch_path], capture_output=True, text=True)
        if r.returncode != 0:
            raise die(f"bsdiff 生成差分失败：{r.stderr.strip()[:200]}")
        return
    try:
        import bsdiff4  # type: ignore
    except ImportError:
        raise die(
            "生成差分需要 bsdiff 工具：本机没有系统 bsdiff，也没有 python 包 bsdiff4。"
            "装一个再跑（apt install bsdiff / pip install bsdiff4），或去掉 --old-apk 只发全量。"
        )
    if hasattr(bsdiff4, "file_diff"):
        bsdiff4.file_diff(old_apk, new_apk, patch_path)
    else:
        with open(old_apk, "rb") as f:
            old_bytes = f.read()
        with open(new_apk, "rb") as f:
            new_bytes = f.read()
        with open(patch_path, "wb") as f:
            f.write(bsdiff4.diff(old_bytes, new_bytes))


def scp(local_path: str, host: str, remote_dir: str) -> None:
    r = subprocess.run(["scp", local_path, f"{host}:{remote_dir}/"], capture_output=True, text=True)
    if r.returncode != 0:
        raise die(f"scp {local_path} 失败：{r.stderr.strip()[:200]}")


def main() -> int:
    ap = argparse.ArgumentParser(description="发布 muse-chat 到自家服务器（全量 + 可选 bsdiff 增量）")
    ap.add_argument("--apk", required=True, help="新 APK 路径（CI 产出的 app-release / MuseChat-flutter-*.apk）")
    ap.add_argument("--old-apk", help="上一版 APK 路径；给了才生成差分包")
    ap.add_argument("--notes", required=True, help="更新说明（多条用 \\n 分隔，与 CI 的 notes 口径一致）")
    ap.add_argument("--version-code", type=int, help="新包 versionCode；缺省用 aapt 解析")
    ap.add_argument("--old-version-code", type=int, help="旧包 versionCode（写进 patch.fromVersionCode）；缺省用 aapt 解析旧包")
    ap.add_argument("--version-name", help="新包 versionName；缺省用 aapt 解析")
    ap.add_argument("--commit", default="", help="提交短哈希，写进 version.json 的 commit 字段")
    ap.add_argument("--out-dir", default="muse-releases-out", help="本地暂存发布物的目录")
    ap.add_argument("--host", default=DEFAULT_HOST, help="SSH 别名（默认 star2，走 ~/.ssh/config）")
    ap.add_argument("--remote-dir", default=DEFAULT_REMOTE_DIR, help="服务器上的发布目录")
    ap.add_argument("--base-url", default=DEFAULT_BASE_URL, help="公网回读验证用的基础地址")
    ap.add_argument("--skip-upload", action="store_true", help="只在本地生成发布物，不 scp、不回读验证")
    args = ap.parse_args()

    if not os.path.isfile(args.apk):
        raise die(f"新 APK 不存在：{args.apk}")
    if args.old_apk and not os.path.isfile(args.old_apk):
        raise die(f"旧 APK 不存在：{args.old_apk}")

    version_code, version_name = args.version_code, args.version_name
    if version_code is None or version_name is None:
        parsed_code, parsed_name = aapt_badging(args.apk)
        version_code = version_code if version_code is not None else parsed_code
        version_name = version_name if version_name is not None else parsed_name
    if version_code is None:
        raise die("拿不到新包 versionCode：没有 aapt/aapt2 可解析，请用 --version-code 显式给出")

    os.makedirs(args.out_dir, exist_ok=True)
    apk_name = f"MuseChat-{version_code}.apk"
    apk_dest = os.path.join(args.out_dir, apk_name)
    shutil.copyfile(args.apk, apk_dest)
    apk_sha = sha256_of(apk_dest)
    apk_size = os.path.getsize(apk_dest)

    patch_block = None
    patch_dest = None
    if args.old_apk:
        old_code = args.old_version_code
        if old_code is None:
            old_code, _ = aapt_badging(args.old_apk)
        if old_code is None:
            raise die("拿不到旧包 versionCode：没有 aapt/aapt2 可解析，请用 --old-version-code 显式给出")
        if old_code >= version_code:
            raise die(f"旧包 versionCode（{old_code}）必须小于新包（{version_code}），差分方向反了")
        patch_name = f"patch-{old_code}-{version_code}.bsdiff"
        patch_dest = os.path.join(args.out_dir, patch_name)
        make_patch(args.old_apk, args.apk, patch_dest)
        patch_block = {
            "fromVersionCode": old_code,
            "url": patch_name,
            "sha256": sha256_of(patch_dest),
            "size": os.path.getsize(patch_dest),
        }

    manifest = {
        "versionCode": version_code,
        "versionName": version_name or "",
        "commit": args.commit,
        "notes": args.notes.replace("\\n", "\n"),
        "apk": apk_name,
        "apkSha256": apk_sha,
        "apkSize": apk_size,
        # 旧客户端口径兼容（读 size 字段）；新客户端读 apkSize，两者同值
        "size": apk_size,
        "patch": patch_block,
    }
    manifest_path = os.path.join(args.out_dir, "version.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(f"发布物已生成：{args.out_dir}/（{apk_name} {apk_size} 字节"
          + (f"，差分 {patch_block['size']} 字节 from build {patch_block['fromVersionCode']}" if patch_block else "，无差分")
          + "）")

    if args.skip_upload:
        print("--skip-upload：跳过上传与回读验证")
        return 0

    # 先传包体，最后传 version.json：客户端任何时刻读到的清单都指向已存在的文件
    scp(apk_dest, args.host, args.remote_dir)
    if patch_dest:
        scp(patch_dest, args.host, args.remote_dir)
    scp(manifest_path, args.host, args.remote_dir)
    print(f"已上传到 {args.host}:{args.remote_dir}/")

    # 公网回读验证：字段必须与本地生成的清单逐项一致
    url = args.base_url.rstrip("/") + "/version.json"
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            remote = json.loads(resp.read().decode("utf-8"))
    except Exception as e:  # noqa: BLE001
        raise die(f"回读 {url} 失败：{e}")
    checks = {
        "versionCode": version_code,
        "apkSha256": apk_sha,
        "apkSize": apk_size,
    }
    if patch_block:
        rp = remote.get("patch") or {}
        checks["patch.sha256"] = patch_block["sha256"]
        if rp.get("sha256") != patch_block["sha256"] or rp.get("fromVersionCode") != patch_block["fromVersionCode"]:
            raise die(f"回读校验失败：patch 块不一致（远端 {rp}）")
    for key in ("versionCode", "apkSha256", "apkSize"):
        if remote.get(key) != checks[key]:
            raise die(f"回读校验失败：{key} 远端 {remote.get(key)} != 本地 {checks[key]}")
    print(f"回读验证通过：{url} → build {version_code}"
          + (f"，增量 {patch_block['size']} 字节" if patch_block else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
