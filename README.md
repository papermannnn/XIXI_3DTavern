# 仙侠酒馆 3D / H5 · Xianxia Tavern

> 一个能「推门而入」的修仙酒馆——不只是带表单的网页，而是一段可以慢慢走的空间。

[![License: MITNC-1.1](https://img.shields.io/badge/License-MITNC--1.1-orange.svg)](LICENSE)
[![Vue 3.5](https://img.shields.io/badge/Vue-3.5-42b883.svg)](https://vuejs.org/)
[![three.js 0.171](https://img.shields.io/badge/three.js-0.171-black.svg)](https://threejs.org/)
[![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)

**在线演示**：https://xianxia-tavern.app.workbuddy.host/?sharecode=XNAJEZMQ4I

**发布实录（EdgeOne Skills&MCP 征文）**：[不买服务器、免备案，用 WorkBuddy 连接 EdgeOne Maker 搭建我的仙侠酒馆](https://cloud.tencent.com/developer/article/2821684)

**内测交流群**：汐汐酒馆摸鱼群 · QQ 群号 `1108111420`（二维码见文末）

**关注作者的 B 站**：[空间 7756408 · 欢迎关注](https://space.bilibili.com/7756408)

---

## 这个项目从哪来

### 先有 2D 酒馆，才有 3D 酒馆

本项目脱胎于一个**正在运营、由 AI 全面驱动的 2D 修仙主题网页端酒馆**：

- 创建角色时只选择初始装备，材料与灵石都要在冒险中亲手获得；
- 拿着这些物品与建筑 AI 交互，打造更强大的装备；
- 可以拜入宗门、向师尊 AI 学习，也可以自创一门功法；
- 在特殊副本里获得灵宠；
- 整个世界由 AI 自主演进，会主动向玩家发布任务与事件。

它更像一次「**修仙题材的元宇宙**」尝试：数值、世界状态、AI 编排与养成体系都已经相当完整，但表现层只是一张张 2D 面板，「场景」是 AI 输出的散文。

### 为什么要做 3D

简单的 2D 网页总觉得不够有沉浸感。于是有了把表现层重写成 3D 的念头——做一个**能「推门而入」的仙侠酒馆**：

> 第一人称走进大堂，能看见座位、酒水、来往的人；再顺着青芜桥逛到山下坊市，手里还攥着一卷记着配方与行照的物证卷。它更像一段可以慢慢走的空间，而不是一堆列表和按钮。

整个 3D 版的立场是：**保留 AI 文字结算，3D 只演出服务端已裁定的事实**，不做本地预测、不做实时动作战斗。技术上是独立前端工程，与后端零代码、零构建依赖，只通过 HTTP 耦合；没有后端时自动降级为离线演示快照，开箱即可逛。

最终收拢成五个可逛的场景：入口页迎客，第一夜用信物、3D 氛围与专门适配的语音立住「初入山门」的叙事起点，大堂是第一人称主场，茶舍 / 灵泉 / 洞府 / 百艺阁各有外壳与灯光，山下坊市则完整重建了水乡瀑布、河道、摇橹船夫、天上锦鲤与两岸高精街区。

---

## 特性一览

| 能力 | 说明 |
| --- | --- |
| 第一人称漫游 | WASD + 拖拽视角 + 触屏摇杆，`F` 切换调试环视 |
| 六景 3D 场景 | 大堂、茶舍、灵泉、洞府、百艺阁、坊市；关键资产由 Blender 导出 GLB |
| 程序化坊市 | 街区、水面、天气、山水与市井小景，配分级资产按需加载 |
| 两夜本地剧情 | 第一夜 / 第二夜分支叙事 + 3 件故事 GLB + 本地存档 |
| 声音 | 原创配乐《檐下灯》+ 11 段离线英文配音 + 3D 口型同步，Music / Voice 独立开关 |
| 中英双语 | 默认中文，右上角即时切换；`?lang=zh` / `?lang=en` 可覆盖 |
| 完整交互 | 注册 / 创角 / Fieldbook / 委托 / 行记 / 坊市交易与拍卖等（配合契约模拟器可跑通写链路） |
| 离线演示 | 无后端自动降级到脱敏快照，顶部标注「离线演示数据」，写操作禁用 |

技术栈：Vue 3.5 + TypeScript 5.7 + Vite 6 + three.js 0.171，运行时依赖只有 `vue` 与 `three`。

---

## 画面一览

以下均为演示版真浏览器实拍（只读数据、已脱敏）：

| 入口 · 海报式迎客 | 第一夜 · 初入山门 |
| --- | --- |
| ![入口海报](screenshots/01-entry.png) | ![第一夜](screenshots/02-first-night.png) |

| 大堂 · 第一人称主场 | 山下坊市 · 青芜桥与两岸街区 |
| --- | --- |
| ![大堂](screenshots/03-hall.png) | ![坊市](screenshots/04-market.png) |

---

## 快速开始

```bash
npm install
npm run dev      # http://127.0.0.1:5310/
npm run build    # vue-tsc --noEmit && vite build
npm run preview  # 预览生产构建
```

**无需后端即可体验**：没有 API 时页面自动切换到离线演示数据（顶部标注「离线演示数据」，写操作禁用）。

如需在本地跑通写链路，可启动契约模拟器回放脱敏响应样本：

```bash
node tools/mock-server/server.mjs --port 5411
```

> 契约模拟器仅用于验证前端与接口契约的对接，不代表线上行为；重启会清空新增账号与交易状态。

---

## 目录结构

```
assets/gltf/*.glb         Blender 导出产物（118 件）
assets/manifest*.json     公共清单与场景独立清单
src/api/                  接口访问层（信封解包、账号、座位、委托、市场、社交）
src/data/                 归一化数据层、摆位 JSON、离线演示 fixtures、音频总线
src/data/placement/*.json 所有坐标集中于此，改布局不改 TS
src/scene/                引擎、第一人称、场景构建、角色、坊市、演出舞台
src/three/loader.ts       GLB 加载 / 实例化 / 座位换色
src/components/           HUD、面板、故事页、市场、社交、声音设置
src/audio/                配乐与 11 段配音
src/locales/              中英词库
tools/blender/            建模脚本（脚本即资产源码）
tools/mock-server/        契约模拟器
tools/probe/              无头浏览器取证与回归
```

---

## 许可

本项目采用 **MITNC-1.1（MIT + No Capture License）** 授权，详见 [LICENSE](LICENSE)，版权归 PaperMann 所有。

- 除「排除方」外，任何人可免费使用、修改、分发、再许可乃至出售本作品。
- **署名要求（作者附加条款）**：任何使用、修改或再分发都须醒目保留 `Copyright (c) 2026 PaperMann` 及项目归属信息，**不得删除、隐藏或篡改署名**，且须延续至所有衍生作品；违反即终止授权。详见 [LICENSE](LICENSE) 顶部。
- 该协议在 MIT 基础上加入「No Capture」排除条款与文本/数据挖掘（TDM）保留条款：对符合协议定义的排除方（含其控制的爬虫、训练 / 微调 / 蒸馏 / 评估流水线）不授予任何权利，衍生作品须延续该条款。
- **注意**：MITNC-1.1 属于 *source-available*（源码可用）许可，因含针对特定主体的限制，**不符合 OSI 开源定义**，不是 OSI 认证的开源许可证。
- 第三方依赖与素材（Vue、three.js、Kokoro-82M 合成配音等）各自遵循原许可，不受 MITNC-1.1 重新授权，详见 [NOTICE](NOTICE)。

本作品按「原样」提供，不附带任何明示或默示担保，详见 LICENSE 第 3 节。

---

## 一起聊聊

如果你也对修仙、对 AI 驱动的世界感兴趣，或者想试玩、提建议、一起摸鱼，欢迎加入测试群：

**汐汐酒馆摸鱼群** · QQ 群号 `1108111420`

![汐汐酒馆摸鱼群二维码](qq-group.png)

也欢迎关注作者的 **B 站账号**（[space.bilibili.com/7756408](https://space.bilibili.com/7756408)），或私信获取内测群资格、到[征文评论区](https://cloud.tencent.com/developer/article/2821684)交流。
