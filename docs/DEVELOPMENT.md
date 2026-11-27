# 方块消除 · 开发文档

## 1. 分工
- **Claude(Linux 本机 /home/dev/block-elimination,分支 polish)**:玩法/开发文档与全部代码;本机构建、测试、截图自检。
- **Codex(Windows)**:美术(只用内置 image_gen 出图,效果图 → 用户验收 → 切图)、测试配合(打包后的自动试玩、截图、微信开发者工具检查)、桌面试玩包。
- **用户**:试玩、美术选择、最终验收。

## 2. 代码结构
见 README.md「代码结构」。本阶段新增:
- src/ui/sound.ts:合成音效(Web Audio;微信用 `wx.createWebAudioContext`)。
- src/platform/wechat-shared.ts:两个微信入口共用的震动、音频、音效开关存档、版本号。
- src/ui/game.ts:`FEEL` 手感参数、拿起/吸附/预告/落下/逐格消除/震屏/飘字;`SHOW_SCORE` 开关。
- 旧的 v2 重写分支(木作风格)只作参考,不合并。

## 3. 命令(Node ≥ 24)
| 命令 | 作用 |
| --- | --- |
| `npm ci` | 安装 |
| `npm run dev` | http://127.0.0.1:4173 试玩(`?unlock=all&play=levels` 全关;`?device=plain` 关掉模拟刘海和胶囊) |
| `npm test` | 构建 + 234 项规则/平台/打包测试 |
| `npm run test:ui` 等 | Playwright 真实拖拽冒烟;Linux 本机需 `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome` |
| `npm run build` | dist/web(桌面试玩)+ platforms/miniprogram + platforms/minigame |

已知:`test:economy` 第 146 行(二星补差额)在旧版原样代码上就失败,与本阶段改动无关,待查。

## 3b. 页面美术导入
- 0.5.0 起全部页面用 B「软陶黏土」切图,原图在仓库外 /home/dev/block-art/b-slices/ui(界面通用件、主页、弹窗、签到、任务、商店、图标)和 b-slices/game(游戏页、选关地图、玩法插图、美术字);每份交付带 slices.json(九宫格 insets、文字安全区、按效果图量的 pages 版式)。旧切图只剩微信排行榜页还在用。
- `node scripts/import-page-art.mjs` 读两份 slices.json 的九宫格,按游戏内最大显示尺寸 ×3 缩小(大幅插画和大面板 ×2,`d: 2`)、调色板压缩,输出 assets/pages/ 和 src/ui/pages-data.ts;表外的旧文件会删掉。换图或调尺寸只改脚本里的 B_UI / B_GAME 表再跑一遍。
- 美术字(夸奖、连消、数字、+、×,中英两套):`node scripts/import-praise-b.mjs`。
- 方块碎屑直接从该颜色方块图上截一小块飞出去,不另外染色。
- 九宫格按钮比原图矮时,两端整体等比缩小(`PageArt.nine` 按原图高度算比例),药丸按钮在任何高度都保持圆头。
- 九宫格拼缝对齐到整像素并互相多盖 1 个像素:否则 Windows Edge(显卡加速)上按钮和框体会出现细黑网格线。
- 页面文字(`outlined`)不加描边,只用淡投影;用户规定所有页面文字不要黑色描边。
- 文字一律按字形墨迹垂直居中(`inkY`:alphabetic 基线 + measureText 的实际上下沿):canvas 的 middle 在 Windows 微软雅黑下偏上,按钮字看着贴顶。
- 浏览器参数:`?home=0` 直接进游戏页;`?stamina=free` 闯关不扣体力(测试脚本都带这两个)。

## 4. 微信适配要点
- 发布形态:微信小游戏(platforms/minigame);普通小程序工程保留但不上架游戏类目。
- 右上角胶囊:启动读 `wx.getMenuButtonBoundingClientRect()`,标题与胶囊中线对齐,标题居中且右侧不放任何东西;读不到时使用默认安全区。浏览器预览默认模拟 44px 状态栏 + 胶囊(右 7px、上 48px、87×32),桌面试玩就能看出是否遮挡。
- 分包(0.2.9 起):小游戏主包上限 4MB。主包只放代码、方块图集(assets/ui)、加载页用的背景和 Logo;其余页面美术放分包 `art/`,新玩法/弹窗插画/主页大图/夸奖美术字放分包 `fx/`(划分规则在 src/ui/packs.ts,构建按它拷文件、给每个分包写空 game.js、打印各包大小,主包超 4MB 会警告)。启动先显示加载页(背景 + Logo + 金色进度条“加载中 N%”),`wx.loadSubpackage` 下载两个分包并等图片解码完再进游戏;12 秒还没好就先进游戏,缺的图用代码画法顶上,下载完自动换上。浏览器和普通小程序不分包,加载页只等图片加载。
- 测试版(开发版/体验版)与本机/file:// 预览:广告和金币入口直接领取(测试便捷模式);正式版走真实广告。

## 5. 版本与桌面试玩
- 版本号在 package.json `version`(从 0.1.0 起),构建注入。**每修一个问题升一个小版本**。
- 我在本机 `npm run build` 后把 dist/web 复制到 /tmp/block-builds/<版本>/;Codex scp 到 Windows `C:/work/block-builds/<版本>/`,桌面快捷方式「方块消除 <版本>.lnk」= Edge `--app` 打开 `index.html`(0.7.0 起去掉了 `?unlock=all`:用户 2026-11-27 要求桌面版和玩家一样按真实进度解锁,地图翻不过当前关;要全关试玩时手动加 `?unlock=all`;难度调试等测试工具本地打开就有,不靠这个开关),窗口 430×932,独立浏览器配置 `C:\work\block-builds\browser-profile`(存档跨版本保留)。新版本:旧快捷方式改名为新版本号并指向新目录。

## 6. 交付前自检
1. `npm test` 全过;`test:ui / visual / powerups / tutorial / levels / layout / destructive / design-states` 通过。
2. 本机截图:拖动预告、消除中、落下、设置面板,看胶囊区留空、文字不溢出。
3. Codex 打包后 headless 截图 + 自动试玩回传;我看过再交用户。
