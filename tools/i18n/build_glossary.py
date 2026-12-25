#!/usr/bin/env python3
"""构建 data/i18n/glossary.en.json —— 英文实例核心术语表 v0.1。

来源与规则：
- 实体名优先复用旧馆 tm.json（4,027 条）的已定译名，保证与旧馆同源；
- tm 缺失、或需要在新实例统一裁决的条目，在本文件 AUTHORED 显式登记；
- 只收录「命名权威」需要的核心术语（300–500 条），不是全量翻译记忆库；
- 只读旧馆数据，不改旧馆任何文件；旧 CONTRACT 继续只约束中文馆。

用法::

    python tools/i18n/build_glossary.py            # 写 data/i18n/glossary.en.json
    python tools/i18n/build_glossary.py --check    # 只校验与打印，不写盘
"""

from __future__ import annotations

import argparse
import collections
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OLD = ROOT.parent / "abyss-tavern"
DATA = OLD / "game-packs/xianxia/backend/plugins/xianxia/data"
TM_PATH = OLD / "tools/i18n/tm.json"
OUT = ROOT / "data/i18n/glossary.en.json"

# 全量收录的类别（实体命名权威）。物品另行按排除表挑选。
ALL_CATEGORIES = {
    "realm", "realm_stage_label", "spirit_root", "spirit_root_hidden", "lineage",
    "currency", "rarity_labels", "rarity_loot_labels", "rarity_technique_labels",
    "region", "place", "dungeon", "dungeon_hidden", "loot_profile", "technique_type",
    "world", "world_era", "faction", "title", "building", "technique", "monster",
}

# 物品里暂不进入 glossary 的 13 条：真解/灵契成对系列，属秘境深层奖励，
# 先由 tm 承担内容翻译；命名权威等 v2 再补。
ITEM_EXCLUDE = {
    "骨卜真解", "渡阶真解", "封门真解", "镇碑真解", "血祭真解", "定界真解",
    "雷契", "卜灵契", "阶灵契", "门灵契", "碑灵契", "祭灵契", "界灵契",
}

# (中文, English, kind, note, override_tm)
AUTHORED = [
    # ---- 地名：tm 只收了复合名，单名补登 ----
    ("黑风岭", "Blackwind Ridge", "place", "tm 复合名『黑风岭地界』= Blackwind Ridge；单名补登", False),
    ("乱葬盆地", "Massgrave Basin", "place", "由『黑风岭·乱葬盆地』拆出", False),
    ("黑风寨", "Blackwind Stockade", "place", "由『黑风寨废址』拆出", False),
    ("雾涧栈道", "Mistravine Plank Road", "place", "12-15 新内容；雾涧=Mistravine，与『雾涧燃瘴香』同源", False),
    ("外门坊市", "Outer Sect Market", "place", "宗门线；v1 不暴露", False),
    ("药园", "Herb Garden", "place", "由『药园·百草圃』拆出", False),
    ("雾隐坡", "Mistveil Slope", "place", "12-15 新内容；与『雾隐界碑拓』同源", False),
    ("云梦泽", "Clouddream Marsh", "place", "由区域名『云梦泽水系』拆出", False),
    ("千岛湖", "Thousand Isles Lake", "place", "由『千岛湖·水府遗迹』拆出", False),
    ("水府遗迹", "Water Palace Ruins", "place", "同上", False),
    ("莲花荡", "Lotus Shallows", "place", "由『云梦泽·莲花荡』拆出", False),
    ("织星台", "Starweave Terrace", "place", "由『织星台遗址』拆出", False),
    ("悬阶", "Hanging Stair", "place", "由『悬阶秘境』拆出", False),
    ("裂隙边缘", "Rift's Edge", "place", "由『乱魔盆地·裂隙边缘』拆出", False),
    ("黑风岭·雾涧栈道", "Blackwind Ridge · Mistravine Plank Road", "dungeon", "12-15 新秘境；由『黑风岭』+『雾涧栈道』组合，tm 未收录", False),
    ("青岚山麓·雾隐坡", "Azuremist Foothills · Mistveil Slope", "dungeon", "12-15 新秘境；青岚山麓=Azuremist Foothills，tm 未收录", False),
    # ---- 隐藏灵根血脉 ----
    ("雷部真传", "Thunder Ministry True Lineage", "lineage", "tm 缺失；雷部=Thunder Ministry，真传=True Lineage", False),
    ("广寒正脉", "Cold Moon Orthodox Line", "lineage", "tm 缺失；广寒沿用 tm 的 Cold Moon（广寒锁霜阵）", False),
    ("青冥秘录", "Azurevoid Secret Records", "lineage", "tm 缺失；青冥=Azure Void，合写 Azurevoid 保持专名感", False),
    ("玄夜遗典", "Mystic Night Legacy Codex", "lineage", "tm 缺失；玄夜沿用 tm 的 Mystic Night（玄夜封灵阵）", False),
    # ---- 灵根纯度 / 相性 ----
    ("初觉", "First Awakening", "root_purity", "灵根纯度 1/4；旧馆无 tm", False),
    ("凝真", "Condensed Truth", "root_purity", "纯度 2/4；凝真=凝练真元", False),
    ("纯一", "Pure Unity", "root_purity", "纯度 3/4", False),
    ("通明", "Clear Illumination", "root_purity", "纯度 4/4", False),
    ("相契", "Attuned", "root_affinity", "灵根与功法相性；UI 可写 Attuned", False),
    ("相安", "Neutral", "root_affinity", "相性中性", False),
    ("相冲", "Clashing", "root_affinity", "相性冲突", False),
    # ---- 12-15 新增物品（tm 未收录）----
    ("避雾符", "Mist-Warding Talisman", "item", "12-15 新内容，tm 未收录", False),
    ("栈道暗语帖", "Plank-Road Cipher Notes", "item", "12-15 新内容；栈道=Plank Road，暗语=cipher", False),
    ("雾涧燃瘴香", "Mistravine Miasma-Burning Incense", "item", "12-15 新内容；与地名『雾涧栈道』同源", False),
    ("雾隐界碑拓", "Rubbing of the Mistveil Boundary Stele", "item", "12-15 新内容；界碑=boundary stele，拓=rubbing", False),
    ("雾田宁心香", "Mistfield Calming Incense", "item", "12-15 新内容；宁心=calming the heart", False),
    # ---- NPC（人名音译，D7）----
    ("玄诚子", "Xuanchengzi", "npc", "人名音译（D7）；宗门线，v1 不暴露", False),
    ("苏问渠", "Su Wenqu", "npc", "人名音译；宗门线，v1 不暴露", False),
    ("沈砚", "Shen Yan", "npc", "人名音译；宗门线，v1 不暴露", False),
    # ---- 3D 竖幌/招牌单字（B4：图标或首字母）----
    ("酒", "Wine", "sign", "3D 竖幌 88×112/62px；英文用短形 W 或酒杯图标", False),
    ("茶", "Tea", "sign", "短形 T 或茶盏图标", False),
    ("药", "Herbs", "sign", "短形 H 或药葫芦图标", False),
    ("工", "Craft", "sign", "短形 C 或锤凿图标", False),
    ("戏", "Stage", "sign", "短形 S 或面具图标", False),
    ("市", "Market", "sign", "短形 M 或钱串图标", False),
    ("铺", "Shop", "sign", "短形 P 或柜台图标；与 Market 区分", False),
    ("无名", "Unnamed", "sign", "shopSign 兜底；竖幌用 ? 或留白牌", False),
    # ---- 场景 / UI / 玩法核心词（40 条）----
    ("酒馆大堂", "Tavern Hall", "venue", "场景短标签 Hall；匾额控制在 4 词内", False),
    ("茶舍", "Tea House", "venue", "场景短标签 Tea House；『云梦茶舍』= Clouddream Teahouse", False),
    ("灵泉", "Spirit Spring", "venue", "场景短标签 Spring", False),
    ("洞府", "Cave Dwelling", "venue", "场景短标签 Dormitory；住宿玩法统一 Cave Dwelling（勿用 Lodging，避开后端 dorm 口径）", False),
    ("百艺阁", "Hundred Arts Pavilion", "venue", "场景短标签 Artisans；匾额缩写 Hundred Arts", False),
    ("坊市", "Market", "venue", "场景短标签 Market；地块一律 plot", False),
    ("告示板", "Notice Board", "ui", "按钮文案 Notice board；3D 木牌用 Board", False),
    ("委托", "Commission", "ui", "复数 Commissions；接单 take a commission", False),
    ("行记", "Journal", "ui", "页签 Adventure log；单条记录 log entry", False),
    ("战报", "Expedition Report", "ui", "短标签 Report；与行记分开", False),
    ("结算", "Settlement", "ui", "动词用 settle；不要写 Settle ment", False),
    ("秘境", "Sanctum", "ui", "tm 独立词条 Secret Realm、复合名多为 Sanctum；新实例统一 Sanctum（旧馆不改）", True),
    ("功法", "Technique", "ui", "功法类型见 technique_type；心法 Heart Method", False),
    ("灵根", "Spirit Root", "ui", "单系 Metal/Wood/Water/Fire/Earth；隐藏系 Thunder/Ice/Wind/Dark", False),
    ("境界", "Realm", "ui", "Qi Refining / Foundation Establishment / Golden Core / Nascent Soul / Spirit Transformation", False),
    ("修为", "Cultivation", "ui", "进度条 Cultivation progress", False),
    ("突破", "Breakthrough", "ui", "动词 break through；名词大写", False),
    ("打坐", "Meditation", "ui", "", False),
    ("丹田", "Dantian", "ui", "音译保留；正文首次出现可括注 lower elixir field", False),
    ("经脉", "Meridians", "ui", "", False),
    ("灵气", "Spirit Qi", "ui", "简称 Qi；xianxia 术语统一大写（C4）", False),
    ("灵石", "Spirit Stone", "ui", "货币/材料同形；不要小写 spirit stone", False),
    ("铜钱", "Copper", "ui", "tm 为 Copper Coin；UI 计价单位统一 Copper，长文可 Copper Coin", True),
    ("酒馆币", "Tavern Coin", "ui", "平台币；与 Copper 区分", False),
    ("贡献", "Contribution", "ui", "宗门贡献 Sect Contribution；累计贡献 Total Contribution", False),
    ("精力", "Stamina", "ui", "tm 精力/体力均译 Stamina；上限 max Stamina", False),
    ("灵兽", "Spirit Beast", "ui", "妖兽见 Demonic Beast", False),
    ("妖兽", "Demonic Beast", "ui", "tm 单词条 Beast；正文统一 Demonic Beast，复合名保留 Beast（Beastking）", True),
    ("丹药", "Pill", "ui", "tm 为 elixir；UI/物品统一 Pill，长文可用 elixir", True),
    ("炼丹", "Alchemy", "ui", "工坊 Alchemy Workshop", False),
    ("炼器", "Artificing", "ui", "动词 craft；工坊 Artificing Workshop", False),
    ("符箓", "Talisman Art", "ui", "单张符 talisman；符箓一道 Talisman Art", False),
    ("阵法", "Formation Art", "ui", "具体阵 formation；阵法一道 Formation Art", False),
    ("名帖", "Calling Card", "ui", "UI 已用 Calling card；复数 Calling cards", False),
    ("同行者", "Wayfarer", "ui", "复数 Wayfarers；系统名 Wayfarers", False),
    ("掌册人", "Keeper", "ui", "专指坊市掌册人，首字母大写；与宗门执事区分", False),
    ("小队", "Party", "ui", "队伍 party；队长 party leader", False),
    ("出发", "Set Out", "ui", "按钮 Set out；名词 departure", False),
    ("背包", "Inventory", "ui", "UI 页签 Items；数据层 inventory", False),
    ("求购", "Wanted", "ui", "市场页签 Wanted；动词 request to buy", False),
]

ALLOWED_KINDS = {
    "realm", "realm_stage_label", "spirit_root", "spirit_root_hidden", "root_purity",
    "root_affinity", "lineage", "currency", "rarity_labels", "rarity_loot_labels",
    "rarity_technique_labels", "region", "place", "dungeon", "dungeon_hidden",
    "loot_profile", "technique_type", "world", "world_era", "faction", "title",
    "building", "technique", "monster", "item", "npc", "sign", "venue", "ui",
}


def has_cjk(value: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" for ch in value)


def load(cls):
    if cls is dict:
        return json.loads(Path(cls).read_text()) if False else None
    return None


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def extract_entities():
    """从旧馆修仙包数据抽取实体名候选（category, zh, key）。只读。"""
    out = []

    def add(cat, zh, key=None):
        zh = (zh or "").strip()
        if zh:
            out.append({"cat": cat, "zh": zh, "key": key})

    realms = load_json(DATA / "realms.json")
    for r in realms.get("realms", []):
        add("realm", r.get("label"), r.get("key"))
    for s in realms.get("stage_labels", []):
        add("realm_stage_label", s)

    roots = load_json(DATA / "spirit_roots.json")
    for r in roots.get("open", []):
        add("spirit_root", r.get("label"), r.get("key"))
    for r in roots.get("hidden", []):
        add("spirit_root_hidden", r.get("label"), r.get("key"))
        add("lineage", r.get("lineage"), r.get("key"))

    for k, v in load_json(DATA / "currencies.json").get("types", {}).items():
        add("currency", v.get("name"), k)

    rar = load_json(DATA / "rarity.json")
    for group in ("labels", "loot_labels", "technique_labels"):
        for k, v in (rar.get(group) or {}).items():
            add("rarity_" + group, v if isinstance(v, str) else v.get("label"), k)

    for r in load_json(DATA / "regions.json").get("regions", []):
        add("region", r.get("label"), r.get("key"))
        for loc in r.get("location_keys") or []:
            add("place", loc)

    dun = load_json(DATA / "dungeons.json")
    for d in dun.get("dungeons", []):
        add("dungeon", d.get("name"), d.get("key"))
    for d in dun.get("hidden_dungeons", []):
        add("dungeon_hidden", d.get("name"), d.get("key"))
    for k, v in (dun.get("loot_profiles") or {}).items():
        add("loot_profile", v.get("label"), k)

    def walk_items(node):
        if isinstance(node, list):
            for it in node:
                walk_items(it)
        elif isinstance(node, dict):
            if isinstance(node.get("name"), str):
                add("item", node.get("name"))
            else:
                for v in node.values():
                    walk_items(v)

    items = load_json(DATA / "items.json")
    for grp in ("starter", "shops", "drops", "consumables"):
        walk_items(items.get(grp))

    for t in load_json(DATA / "techniques.json").get("techniques", []):
        add("technique", t.get("name"), t.get("key"))
        add("technique_type", t.get("type"))

    for m in load_json(DATA / "monsters.json").get("monsters", []):
        add("monster", m.get("name"), m.get("key"))

    for b in load_json(DATA / "tavern_buildings.json").get("buildings", []):
        add("building", b.get("name"), b.get("code"))

    for t in load_json(DATA / "titles.json").get("titles", []):
        add("title", t.get("name"), t.get("code"))

    world = load_json(DATA / "world.json")
    add("world", world.get("world", {}).get("name"))
    add("world_era", world.get("world", {}).get("era"))
    for f in world.get("factions", []):
        add("faction", f.get("canonical_name"), f.get("faction_key"))

    # 去重（同 cat 同 zh）
    seen = set()
    uniq = []
    for it in out:
        k = (it["cat"], it["zh"])
        if k in seen:
            continue
        seen.add(k)
        uniq.append(it)
    return uniq


def build():
    tm = load_json(TM_PATH).get("terms", {})
    entities = extract_entities()

    terms = {}
    kind_of = {}
    categories = collections.defaultdict(list)
    missing_tm = []
    conflicts = []
    duplicates = []

    def put(zh, en, kind, note, source):
        terms[zh] = {"en": en, "kind": kind, "source": source, "note": note}
        kind_of[zh] = kind

    for it in entities:
        zh, cat = it["zh"], it["cat"]
        if cat == "item" and zh in ITEM_EXCLUDE:
            continue
        if cat not in ALL_CATEGORIES and cat != "item":
            continue
        categories[zh].append(cat)
        if zh in terms:
            continue
        en = tm.get(zh)
        if isinstance(en, str) and en.strip():
            put(zh, en.strip(), cat, "复用 tm 已定译名", "tm")
        else:
            missing_tm.append(it)

    for zh, en, kind, note, override in AUTHORED:
        categories[zh].append(kind)
        if zh in terms:
            cur = terms[zh]
            # 不要把具体实体类别（currency/technique_type/building…）降级成展示类别。
            downgrade = kind in {"ui", "venue", "sign"} and cur["kind"] not in {"ui", "venue", "sign"}
            kind_final = cur["kind"] if downgrade else kind
            if cur["en"] != en:
                conflicts.append({"zh": zh, "tm_or_prev": cur["en"], "glossary": en, "kind": kind_final})
                cur.update({"en": en, "kind": kind_final, "source": "tm-override", "note": note})
            else:
                cur.update({"kind": kind_final, "note": note})
        else:
            if zh in tm and isinstance(tm[zh], str) and tm[zh].strip() and tm[zh].strip() != en:
                conflicts.append({"zh": zh, "tm_or_prev": tm[zh].strip(), "glossary": en, "kind": kind})
                put(zh, en, kind, note, "tm-override")
            elif zh in tm and isinstance(tm[zh], str) and tm[zh].strip() == en:
                put(zh, en, kind, note, "tm")
            else:
                put(zh, en, kind, note, "draft")

    for zh, cats in categories.items():
        if len(set(cats)) > 1:
            duplicates.append({"zh": zh, "categories": sorted(set(cats))})
            extra = sorted(set(cats) - {terms[zh]["kind"]})
            if extra:
                terms[zh]["also"] = extra

    by_kind = collections.Counter(v["kind"] for v in terms.values())
    by_source = collections.Counter(v["source"] for v in terms.values())
    unregistered = [it for it in missing_tm if it["zh"] not in terms]

    meta = {
        "locale": "en",
        "version": "0.1",
        "generated_at": "2026-12-18",
        "generated_by": "tools/i18n/build_glossary.py",
        "scope": "英文原生实例 v1 核心命名权威（非全量翻译记忆库）",
        "count": len(terms),
        "source": {
            "tm": str(TM_PATH.relative_to(OLD.parent)),
            "tm_terms": len(tm),
            "entities_scanned": len(entities),
            "authored": len(AUTHORED),
        },
        "by_kind": dict(sorted(by_kind.items())),
        "by_source": dict(sorted(by_source.items())),
        "rules": {
            "language": "US English；xianxia 术语首字母大写（Qi/Dao/Realm）",
            "naming": "意译优先、人名音译（D7）；同一实体全站同名",
            "authority": "本文件是英文实例命名的唯一真源；AI 新造名必须查表",
            "conflict_policy": "tm 冲突时以本文件为准，并在 conflicts 记录原值；旧馆 tm/CONTRACT 不改",
            "excluded": "物品真解/灵契系列 13 条暂不登记（tm 仍可承担内容翻译）",
            "signs": "3D 竖幌用短形或图标；最小字号与换行见契约 §7",
        },
        "conflicts": conflicts,
        "duplicates_across_categories": duplicates,
        "unregistered_entities": [{"cat": it["cat"], "zh": it["zh"]} for it in unregistered],
    }

    doc = {"meta": meta, "terms": dict(sorted(terms.items()))}
    return doc, meta


def validate(doc, meta):
    errs = []
    if not (300 <= len(doc["terms"]) <= 500):
        errs.append(f"条目数 {len(doc['terms'])} 不在 300–500 范围内")
    for zh, v in doc["terms"].items():
        if not v.get("en") or not str(v["en"]).strip():
            errs.append(f"{zh}: 缺英文")
        if has_cjk(v.get("en", "")):
            errs.append(f"{zh}: 英文里含汉字 -> {v['en']}")
        if v.get("kind") not in ALLOWED_KINDS:
            errs.append(f"{zh}: 未知 kind {v.get('kind')}")
        if "note" not in v:
            errs.append(f"{zh}: 缺 note")
        if v.get("source") not in ("tm", "draft", "tm-override"):
            errs.append(f"{zh}: 未知 source {v.get('source')}")
    if meta["unregistered_entities"]:
        errs.append(f"有 {len(meta['unregistered_entities'])} 个实体既无 tm 也未登记")
    return errs


def main():
    ap = argparse.ArgumentParser(description="构建英文实例 glossary")
    ap.add_argument("--check", action="store_true", help="只校验，不写盘")
    args = ap.parse_args()

    doc, meta = build()
    errs = validate(doc, meta)

    print(f"terms={meta['count']}  kinds={len(meta['by_kind'])}  sources={meta['by_source']}")
    print("by_kind:", json.dumps(meta["by_kind"], ensure_ascii=False))
    print(f"conflicts={len(meta['conflicts'])}  duplicates(cross-cat)={len(meta['duplicates_across_categories'])}  "
          f"unregistered={len(meta['unregistered_entities'])}")
    for e in errs:
        print("ERROR", e)
    if args.check:
        return 1 if errs else 0

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print("wrote", OUT)
    return 1 if errs else 0


if __name__ == "__main__":
    raise SystemExit(main())
