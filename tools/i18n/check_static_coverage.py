#!/usr/bin/env python3
"""离线静态覆盖检查（英文实例 P1 门禁 G1/G2 的骨架）。

做四件事，全部只读：
1. 复跑旧馆 tools/i18n/build_en.py --report，拿到官方口径的 TOTAL 与逐文件数字；
2. 独立重算修仙包 data/*.json 的 CJK 字符串 / tm 命中 / 缺失，与报告互校；
3. 统计四个盲区（campaigns / task_templates / seed 常量 / 酒茶泉菜单）的缺失；
4. 与 2026-12-18 基线对比，输出差异清单；--strict 时按 T1 目标 100% 判定失败。

不会写旧馆任何文件；--json 输出到本工程（默认 .tmp/i18n-eng/static_coverage.json）。

用法::

    python tools/i18n/check_static_coverage.py
    python tools/i18n/check_static_coverage.py --json data/i18n/static-coverage.json
    python tools/i18n/check_static_coverage.py --strict
"""

from __future__ import annotations

import argparse
import ast
import io
import json
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OLD = ROOT.parent / "abyss-tavern"

HAN = re.compile(r"[\u4e00-\u9fff]")

# 2026-12-18 现测基线（用户已确认；见 doc/20 §11）
BASELINE = {
    "tm_terms": 4027,
    "total_required": 4040,
    "total_translated": 1748,
    "coverage": 0.4327,
    "dungeons_required": 2238,
    "dungeons_missing": 1905,
    "dungeons_drop_name_missing": 875,
    "dungeons_drop_desc_missing": 881,
    "blind_campaigns_missing": 891,
    "blind_tasks_missing": 170,
    "blind_seed_missing": 175,
    "blind_menu_missing": 301,
    "blind_total_missing": 1537,
}

T1_TARGET = 1.0


def has_cjk(value: str) -> bool:
    return bool(HAN.search(value))


def iter_texts(node):
    if isinstance(node, dict):
        for value in node.values():
            yield from iter_texts(value)
    elif isinstance(node, list):
        for value in node:
            yield from iter_texts(value)
    elif isinstance(node, str):
        yield node


def json_cjk_values(path: Path) -> set[str]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return {value.strip() for value in iter_texts(payload) if value.strip() and has_cjk(value)}


def assignment_strings(path: Path, names: set[str]) -> set[str]:
    """抽取指定顶层赋值的全部中文字符串常量（不执行模块）。"""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    values: set[str] = set()
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assign):
            continue
        targets = {t.id for t in node.targets if isinstance(t, ast.Name)}
        if not targets.intersection(names):
            continue
        for sub in ast.walk(node.value):
            if isinstance(sub, ast.Constant) and isinstance(sub.value, str):
                text = sub.value.strip()
                if text and has_cjk(text):
                    values.add(text)
    return values


def run_build_report(old: Path) -> tuple[str, dict]:
    """只读复跑 build_en.py --report，解析 TOTAL 与逐文件数字。"""
    build = old / "tools/i18n/build_en.py"
    venv = old / ".venv/Scripts/python.exe"
    python = str(venv) if venv.is_file() else sys.executable
    proc = subprocess.run(
        [python, str(build), "--report"],
        cwd=str(old),
        capture_output=True,
    )
    stdout = proc.stdout.decode("utf-8", errors="replace")
    stderr = proc.stderr.decode("utf-8", errors="replace")
    lines = stdout.splitlines()
    files = {}
    total = None
    for line in lines:
        if line.startswith("TOTAL"):
            m = re.search(r"TOTAL\s+应译\s+(\d+)\s*/\s*已译\s+(\d+)\s*/\s*覆盖率\s+([\d.]+)%", line)
            if m:
                total = {
                    "required": int(m.group(1)),
                    "translated": int(m.group(2)),
                    "coverage": float(m.group(3)) / 100.0,
                }
            continue
        m = re.match(r"^([\w.-]+\.json)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)%$", line.strip())
        if m:
            files[m.group(1)] = {
                "required": int(m.group(2)),
                "translated": int(m.group(3)),
                "missing": int(m.group(4)),
                "coverage": float(m.group(5)) / 100.0,
            }
    return stdout, {"total": total, "files": files, "stderr": stderr, "exit": proc.returncode}


def collect_pack(old: Path) -> dict:
    """独立重算修仙包顶层 data/*.json（与 build_en glob 口径一致）。"""
    data = old / "game-packs/xianxia/backend/plugins/xianxia/data"
    tm = json.loads((old / "tools/i18n/tm.json").read_text(encoding="utf-8"))["terms"]
    excluded = {"beyond_gate_legacy_legends.json", "s1_otherworld_curated_seeds.json"}
    per_file = {}
    all_required = set()
    all_missing = set()
    all_hit = set()
    for path in sorted(data.glob("*.json")):
        if path.name.endswith(".en.json") or path.name in excluded:
            continue
        values = json_cjk_values(path)
        missing = {v for v in values if not (isinstance(tm.get(v), str) and tm[v].strip())}
        hit = values - missing
        per_file[path.name] = {
            "required": len(values),
            "translated": len(hit),
            "missing": len(missing),
            "coverage": round(len(hit) / len(values), 4) if values else 0.0,
        }
        all_required |= values
        all_missing |= missing
        all_hit |= hit
    return {
        "per_file": per_file,
        "required_unique": len(all_required),
        "translated_unique": len(all_hit),
        "missing_unique": len(all_missing),
        "missing": sorted(all_missing),
        "coverage": round(len(all_hit) / len(all_required), 4) if all_required else 0.0,
    }


def collect_blind(old: Path) -> dict:
    """四个盲区：campaigns / task_templates / seed 常量 / 菜单。"""
    pkg = old / "game-packs/xianxia/backend/plugins/xianxia"
    tm = json.loads((old / "tools/i18n/tm.json").read_text(encoding="utf-8"))["terms"]

    def stats(values: set[str]) -> dict:
        missing = {v for v in values if not (isinstance(tm.get(v), str) and tm[v].strip())}
        return {
            "required_unique": len(values),
            "translated_unique": len(values) - len(missing),
            "missing_unique": len(missing),
            "missing": sorted(missing),
        }

    campaigns = set()
    for path in sorted((pkg / "data/campaigns").rglob("*.json")):
        if path.name.endswith(".en.json"):
            continue
        campaigns |= json_cjk_values(path)

    tasks = set()
    task_file = old / "game-packs/xianxia/backend/data/s1_task_templates.json"
    if task_file.is_file():
        tasks |= json_cjk_values(task_file)

    seed_file = pkg / "seed.py"
    seed_names = {
        "DORM_ROOMS", "TAVERN_SEATS", "TEA_HOUSE_SEATS", "DINING_MENU_ITEMS",
        "BUILDING_TEMPLATES", "LUCKY_WHEEL_POOL",
    }
    seed = assignment_strings(seed_file, seed_names) if seed_file.is_file() else set()

    menus = set()
    for name, rel in {
        "S1_TAVERN_DRINKS": "services/adventurer_s1_tavern_seat_service.py",
        "S1_TEA_HOUSE_TEAS": "services/adventurer_s1_tea_house_seat_service.py",
        "S1_HOT_SPRING_DRINKS": "services/adventurer_s1_hot_spring_seat_service.py",
    }.items():
        path = pkg / rel
        if path.is_file():
            menus |= assignment_strings(path, {name})

    return {
        "campaigns": stats(campaigns),
        "task_templates": stats(tasks),
        "seed_constants": stats(seed),
        "menus": stats(menus),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="英文实例静态覆盖离线检查")
    ap.add_argument("--old-repo", default=str(DEFAULT_OLD), help="旧馆路径（只读）")
    ap.add_argument("--json", default=str(ROOT / ".tmp/i18n-eng/static_coverage.json"))
    ap.add_argument("--strict", action="store_true", help="按 T1 目标 100% 判定失败")
    ap.add_argument("--quiet", action="store_true", help="只输出一行摘要")
    args = ap.parse_args()

    old = Path(args.old_repo)
    if not (old / "tools/i18n/build_en.py").is_file():
        print("找不到旧馆 build_en.py:", old)
        return 2

    report_stdout, report = run_build_report(old)
    pack = collect_pack(old)
    blind = collect_blind(old)

    tm = json.loads((old / "tools/i18n/tm.json").read_text(encoding="utf-8"))["terms"]
    blind_missing = set()
    for key in ("campaigns", "task_templates", "seed_constants", "menus"):
        blind_missing |= set(blind[key]["missing"])
    top_missing = set(pack["missing"])
    union_missing = top_missing | blind_missing

    deltas = {}
    if report["total"]:
        deltas["total_required"] = report["total"]["required"] - BASELINE["total_required"]
        deltas["total_translated"] = report["total"]["translated"] - BASELINE["total_translated"]
        deltas["coverage"] = round(report["total"]["coverage"] - BASELINE["coverage"], 4)
    deltas["tm_terms"] = len(tm) - BASELINE["tm_terms"]
    deltas["blind_missing_measured"] = len(blind_missing) - BASELINE["blind_total_missing"]

    doc = {
        "meta": {
            "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "old_repo": str(old),
            "read_only": True,
            "report_exit": report["exit"],
            "strict": args.strict,
        },
        "build_en_report": report["total"],
        "build_en_parsed_files": len(report["files"]),
        "pack_measured": {k: v for k, v in pack.items() if k != "missing"},
        "blind_spots": {k: {kk: vv for kk, vv in v.items() if kk != "missing"} for k, v in blind.items()},
        "union": {
            "top_missing_unique": len(top_missing),
            "blind_missing_unique": len(blind_missing),
            "missing_unique": len(union_missing),
        },
        "baseline_deltas": deltas,
        "gate": {
            "t1_target": T1_TARGET,
            "current_coverage": report["total"]["coverage"] if report["total"] else None,
            "pass": bool(report["total"] and report["total"]["coverage"] >= T1_TARGET),
        },
        "notes": [
            "blind spot 数字按「去重后的中文字符串」计：campaigns 739 + tasks 107 + seed 175 + menu 301 = 1,322；旧文档 1,537 为另一口径（两包并集/site），差异见 baseline_deltas。",
            "campaigns 为修仙包 data/campaigns 递归结果；task_templates 取 backend/data/s1_task_templates.json。",
            "本脚本只读旧馆；build_en 未加 --write。",
        ],
    }

    out = Path(args.json)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    if args.quiet:
        sink = io.StringIO()
        real_stdout = sys.stdout
        sys.stdout = sink
    total = report["total"]
    print("== build_en --report ==")
    if total:
        print(f"TOTAL {total['translated']}/{total['required']} = {total['coverage']:.2%}")
    else:
        print("未解析到 TOTAL；stdout 前 5 行:")
        print("\n".join(report_stdout.splitlines()[:5]))
    print("== 独立重算（修仙包 data/*.json）==")
    print(f"required={pack['required_unique']} translated={pack['translated_unique']} "
          f"missing={pack['missing_unique']} coverage={pack['coverage']:.2%}")
    print("== 盲区（去重中文串）==")
    for key, label in (("campaigns", "campaigns"), ("task_templates", "task_templates"),
                       ("seed_constants", "seed 常量"), ("menus", "酒/茶/泉菜单")):
        b = blind[key]
        print(f"{label:14} required={b['required_unique']:5} missing={b['missing_unique']:5}")
    print(f"盲区 missing 去重合计={len(blind_missing)}  顶层+盲区并集={len(union_missing)}")
    print("== 基线差异 ==")
    print(json.dumps(deltas, ensure_ascii=False))
    print("json ->", out)
    if args.quiet:
        sys.stdout = real_stdout
        print("static_coverage:", json.dumps({"total": total, "missing_union": len(union_missing), "json": str(out)}, ensure_ascii=False))

    if args.strict and not doc["gate"]["pass"]:
        print("STRICT: 未达 T1 100%，判失败")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
