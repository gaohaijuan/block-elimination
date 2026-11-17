# 方块消除 · 开发文档

## 1. 分工
- **Claude(Linux 本机 /home/dev/block-elimination)**:写规则、文档和全部代码;本机构建、截图自检。
- **Codex(Windows)**:只做美术(image_gen 出效果图 → 切图)、测试配合(打包后的自动试玩/截图/微信开发者工具检查)、桌面试玩包。
- **用户**:选美术、真机/桌面试玩、最终验收。

## 2. 技术栈与目录
TypeScript + 单张 Canvas 2D,无引擎、无运行时依赖;esbuild 打包。规则层不碰 DOM/微信 API。
```
src/core/      规则:rng.ts 随机数 / shapes.ts 形状 / board.ts 位运算棋盘 / dealer.ts 供牌 / game.ts 状态与计分
src/ui/        app.ts 主循环·输入·动画·面板 / layout.ts 布局(含胶囊避让) / skin.ts 方块与棋盘绘制(占位,待换切图)
               sound.ts 合成音效(占位) / theme.ts 颜色·字体·文案
src/platform/  types.ts 平台接口 / browser.ts 浏览器预览(模拟刘海+胶囊) / wechat-game.ts 微信小游戏入口
platforms/minigame/   微信开发者工具直接导入的工程(game.js 由构建生成)
scripts/       build.mjs 构建 / dev.mjs 试玩服务器 / bot.ts 贪心机器人测节奏
tests/         node --test 规则测试
docs/          GAMEPLAY.md 玩法正本 / ART_STYLE.md 风格 / ROADMAP.md 进度 / legacy/ 旧版说明
```
旧版(Codex v1)代码保留在 git 标签 `codex-v1`,不再维护。

## 3. 命令(Node ≥ 24)
| 命令 | 作用 |
| --- | --- |
| `npm ci` | 安装 |
| `npm run dev` | http://127.0.0.1:4173 试玩,改代码自动重建,刷新即可 |
| `npm run build` | 生成 dist/web(桌面试玩)和 platforms/minigame/game.js(微信) |
| `npm run check` | 类型检查 + 规则测试 |
| `npm run bot` | 贪心机器人 200 局,打印步数/得分分位数(调供牌难度用) |

浏览器参数:`?reset=1` 清空存档;`?device=plain` 关掉模拟刘海和胶囊。浏览器版暴露 `window.__game`(App 实例)和 `window.__core`(placements/shapeOf/SHAPE_BY_ID)供自动化测试。

## 4. 微信适配
- 发布形态:**微信小游戏**(游戏类目必须走小游戏;普通小程序不能上架游戏)。工程:`platforms/minigame`,在微信开发者工具“导入 → 小游戏”。
- 胶囊避让:启动时读 `wx.getMenuButtonBoundingClientRect()`,顶部一行对齐胶囊中线,`hudRight = 胶囊左边 − 8`;读不到时按 iPhone 标准位置(宽 87、高 32、距右 7)保守预留。浏览器预览默认画一个假胶囊,桌面试玩就能检查遮挡。
- 安全区:`safeArea.top` / 底部 home 条分别避让。
- DPR:画布按 `pixelRatio` 放大,方块缓存按像素尺寸生成。
- 音频:`wx.createWebAudioContext()`(基础库 ≥ 2.19);后台 `onHide` 暂停并存档。
- 震动:`wx.vibrateShort({type})`。
- 测试版(开发版/体验版)`testMode=true`:复活不看广告,按钮写明“测试版免广告”。正式版读 `AD_UNITS`(src/platform/wechat-game.ts),未配置广告位时不给复活。
- 上架前用户自己完成:注册小游戏 AppID、填 project.config.json、软著/自审报告、广告位开通。

## 5. 版本与桌面试玩
- 版本号在 package.json `version`,构建时注入,暂停面板底部和窗口标题显示。
- **每修一个问题升一个小版本**(0.1.0 → 0.1.1 …),一个问题一个版本。
- 桌面试玩:我在本机 `npm run build` 后把 dist/web 复制到 /tmp/block-builds/<版本>/,派 Codex scp 到 Windows `C:/work/block-builds/<版本>/`,桌面快捷方式「方块消除 <版本>.lnk」= Edge `--app` 打开该目录 index.html,窗口 430×932,独立浏览器配置目录 `C:\work\block-builds\browser-profile`。更新时把旧快捷方式改名为新版本号并指向新目录。

## 6. 质量门槛(每个版本交付前)
1. `npm run check` 全过;`npm run bot` 中位步数 ≥ 40(当前约 70)。
2. 本机 Playwright 截图:开局、拖动预告、消除中、结算、暂停,390×844 与 375×667 两种尺寸,检查胶囊区留空、文字不溢出。
3. Codex 在 Windows 打包后自动试玩 20 步并截图回传;我逐张看过才交给用户。
