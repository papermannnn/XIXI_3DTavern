#!/usr/bin/env python3
"""glossary_check.py —— 英文实例术语表校验（离线，门禁 G9 的骨架）。

校验：
1. 结构：条目数 300–500；en 非空且不含 CJK；kind/source/note 合法；
2. 冲突：meta.conflicts 与 terms 的 tm-override 对得上；
3. 碰撞：同一 kind 下不同中文映射到同一英文（同物异名/异名同物）；
4. 未登记：扫描旧馆实体名，列出 glossary 未覆盖的实体（按 build_glossary 的选取口径）；
5. AI 造名查表：--names 传入候选名清单（JSON 数组或每行一个），列出未登记名。

用法::

    python tools/i18n/glossary_check.py
    python tools/i18n/glossary_check.py --strict
    python tools/i18n/glossary_check.py --names .tmp/ai-names.json --json .tmp/i18n-eng/glossary_check.json
"""

from __future__ import annotations

import argparse
import collections
import json
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import build_glossary as bg  # noqa: E402

ROOT = bg.ROOT
DEFAULT_GLOSSARY = ROOT / "data/i18n/glossary.en.json"

CODEX_KINDS = {
    "realm", "realm_stage_label", "spirit_root", "spirit_root_hidden", "root_purity",
    "root_affinity", "lineage", "currency", "rarity_labels", "rarity_loot_labels",
    "rarity_technique_labels", "region", "place", "dungeon", "dungeon_hidden",
    "loot_profile", "technique_type", "world", "world_era", "faction", "title",
    "building", "technique", "monster", "item", "npc", "sign", "venue", "ui",
}


def has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def load_names(path: Path) -> list[str]:
    raw = path.read_text(encoding="utf-8").strip()
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x) for x in data]
        if isinstance(data, dict):
            return [str(x) for x in data.get("names", [])]
    except json.JSONDecodeError:
        pass
    return [line.strip() for line in raw.splitlines() if line.strip()]


def main() -> int:
    ap = argparse.ArgumentParser(description="glossary 校验")
    ap.add_argument("--glossary", default=str(DEFAULT_GLOSSARY))
    ap.add_argument("--old-repo", default=str(bg.OLD))
    ap.add_argument("--names", default=None, help="候选名清单：JSON 数组 / {names: []} / 每行一个")
    ap.add_argument("--json", default=str(ROOT / ".tmp/i18n-eng/glossary_check.json"))
    ap.add_argument("--strict", action="store_true", help="未登记核心实体或结构错误即失败")
    args = ap.parse_args()

    path = Path(args.glossary)
    doc = json.loads(path.read_text(encoding="utf-8"))
    terms = doc.get("terms") or {}
    meta = doc.get("meta") or {}

    errors: list[str] = []
    warnings: list[str] = []

    if not (300 <= len(terms) <= 500):
        errors.append(f"条目数 {len(terms)} 不在 300–500")

    by_kind = collections.Counter()
    by_source = collections.Counter()
    en_by_kind: dict[tuple[str, str], list[str]] = collections.defaultdict(list)

    for zh, entry in terms.items():
        if not isinstance(entry, dict):
            errors.append(f"{zh}: 不是对象")
            continue
        en = (entry.get("en") or "").strip()
        kind = entry.get("kind")
        source = entry.get("source")
        if not en:
            errors.append(f"{zh}: 缺英文")
        if en and has_cjk(en):
            errors.append(f"{zh}: 英文含汉字 -> {en}")
        if kind not in CODEX_KINDS:
            errors.append(f"{zh}: 未知 kind {kind}")
        if source not in ("tm", "draft", "tm-override"):
            errors.append(f"{zh}: 未知 source {source}")
        if "note" not in entry:
            errors.append(f"{zh}: 缺 note")
        by_kind[kind] += 1
        by_source[source] += 1
        if en:
            en_by_kind[(kind, en.lower())].append(zh)

    collisions = []
    for (kind, en), zhs in en_by_kind.items():
        if len(zhs) > 1:
            collisions.append({"kind": kind, "en": en, "zh": sorted(zhs)})

    conflicts = meta.get("conflicts") or []
    for c in conflicts:
        zh = c.get("zh")
        entry = terms.get(zh)
        if not entry:
            errors.append(f"conflict 指向不存在条目: {zh}")
        elif (entry.get("en") or "").strip() != c.get("glossary"):
            errors.append(f"conflict 与 terms 不一致: {zh}")

    # 未登记：复算旧馆实体清单（只读）
    old = Path(args.old_repo)
    old_entities = []
    if (old / "game-packs/xianxia/backend/plugins/xianxia/data").is_dir():
        old_entities = bg.extract_entities()
    unregistered = []
    for e in old_entities:
        zh, cat = e["zh"], e["cat"]
        if cat == "item" and zh in bg.ITEM_EXCLUDE:
            continue
        if cat not in bg.ALL_CATEGORIES and cat != "item":
            continue
        if zh not in terms:
            unregistered.append({"cat": cat, "zh": zh})
    if unregistered:
        warnings.append(f"{len(unregistered)} 个旧馆实体未登记（新增内容优先补 glossary）")

    # AI 候选名查表
    unknown_names = []
    if args.names:
        names_path = Path(args.names)
        known = {(v.get("en") or "").strip().lower() for v in terms.values()}
        for name in load_names(names_path):
            if has_cjk(name):
                unknown_names.append({"name": name, "reason": "candidate_has_cjk"})
                continue
            if name.strip().lower() not in known:
                unknown_names.append({"name": name, "reason": "not_in_glossary"})

    result = {
        "meta": {
            "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "glossary": str(path),
            "version": meta.get("version"),
            "count": len(terms),
            "strict": args.strict,
        },
        "by_kind": dict(sorted(by_kind.items())),
        "by_source": dict(sorted(by_source.items())),
        "collisions": collisions,
        "conflicts": conflicts,
        "unregistered": unregistered,
        "unknown_names": unknown_names,
        "errors": errors,
        "warnings": warnings,
        "pass": not errors and (not args.strict or (not unregistered and not unknown_names)),
    }

    out = Path(args.json)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    print(f"glossary={path}  terms={len(terms)}  version={meta.get('version')}")
    print("by_kind:", json.dumps(result["by_kind"], ensure_ascii=False))
    print("by_source:", json.dumps(result["by_source"], ensure_ascii=False))
    print(f"collisions={len(collisions)}  conflicts={len(conflicts)}  unregistered={len(unregistered)}  "
          f"unknown_names={len(unknown_names)}  errors={len(errors)}")
    for c in collisions[:10]:
        print("  COLLISION", c["kind"], c["en"], "<-", c["zh"])
    for e in errors[:20]:
        print("  ERROR", e)
    for w in warnings[:5]:
        print("  WARN", w)
    for u in unregistered[:10]:
        print("  UNREGISTERED", u["cat"], u["zh"])
    for n in unknown_names[:10]:
        print("  UNKNOWN_NAME", n["reason"], n["name"])
    print("json ->", out)
    return 0 if result["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
