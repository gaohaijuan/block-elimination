# 方块消除 · Block Spree(block-elimination)接手入口

**开工先读**:本机 `.local/RESUME.md`(续工清单与操作细节,不进仓库)和 `docs/LAUNCH_STATUS.md`(上架进度)。

## 项目
- 安卓(Capacitor)上架 Google Play 海外,包名 com.tengdagames.blockspree;英文名 Block Spree,商店标题 Block Spree: Puzzle Game(2026-11-30 按基线 49 定,下次送审时改 Play;旧标题 Block Spree: Block Puzzle)。另有微信小游戏/小程序入口(src/platform/wechat-*)。
- 代码在 `polish` 分支;GitHub 公开仓库 gaohaijuan/block-elimination(远端名 gaohaijuan,默认分支 polish)。origin(yxstart666)本机没有写权限。
- 文档:docs/SYSTEMS.md(体力/签到/商城/存档)、GAMEPLAY.md、CAMPAIGN.md(200 关与难度)、I18N.md(15 种语言)、MOBILE.md(安卓、广告、内购、云存档)、ADS_AGE.md(年龄三档、未满 18 儿童广告、统计只对 18+)、PLAY_CONSOLE.md、STORE_LISTING.md、MOBILE_TEST.md(真机步骤)。

## 用户定的工作约定
- 回复一律中文。
- 上架由本项目独立完成(2026-11-28 起),签名、上传、商店资料、隐私页都自己做;不再找统筹。
- 推送 GitHub 要用户明说才推。
- 每修一个问题升一个版本,x.y.9 之后是 x.(y+1).0;安卓 versionCode = 主×10000 + 次×100 + 修订。
- **出包一天最多一次**(桌面试玩、QA 包、候选包都算),或用户明说要打包才打(用户 2026-11-29,随工作室技能 game-studio-pipeline 统一);出包时装桌面试玩「方块消除 <版本>」并放安卓包到桌面「待验收-方块消除\安卓包-<版本>」。
- 工作室统一流程技能:/home/dev/.agents/skills/game-studio-pipeline(本文件优先;冲突或新经验发给 Candy House 会话合并,不直接改正本)。
- 修问题靠自动检查验证,只报结果,不给用户发截图或修前修后对比图。
- 界面文字不加黑色描边;字要粗(打包了 Noto Sans CJK Bold)、在框面上居中、图标挨着文字;改界面后跑 `npm run test:text`(全部页面 × 15 种语言)。
- 方块配色不改;无尽模式显示得分/最高分,闯关局内不显示分数和金币。
- 重复测试自己跑,不征求意见。
- **Codex 只出图和打包**(打包=跑既定脚本;不切图,界面用部件图 + 代码拼):新开 Windows 本机 Codex 窗口(gpt-6.2-astra,推理极高 xhigh),我写任务单并验收它的图;其余一切稍需判断的活(代码、测试、上架、截图拼版、文案、后台表单)我自己做(用户 2026-11-30 定,随工作室基线 50)。

## 验证
- `npm test`(单测)+ 全部冒烟:`npm run test:<ui|powerups|tutorial|visual|destructive|economy|store|tasks|rewarded|frames|resume|layout|design-states|timer-vfx|rotation-icon|convenience|text|cloud|age|analytics|levels|yard>`(Playwright 需 PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/google/chrome/chrome)。
- 出包:JAVA_HOME=/home/dev/toolchains/jdk-21.0.13.1+2、ANDROID_HOME=/home/dev/toolchains/android-sdk;`npm run mobile:apk`(测试 APK,Google 测试广告)、`npm run mobile:release`(未签名正式 AAB);`npm run mobile:check -- <apk> <aab>` 核包。
