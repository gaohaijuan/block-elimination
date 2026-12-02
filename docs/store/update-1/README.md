# 过审后第一个更新(完善版 1.5.1):送审材料与清单

> 2026-12-02 改写。主人 12-02 定:801 过审后的**第一个更新直接送「完善版」**,不再先送 1.1.9、再送 1.2.0、1.3.0。完善版 = 1.1.x 起攒的全部修复 + Codex 复审 16 条修复 + 小院重做 + 101–200 关重排 + 定时炸弹与 201–230 关(timer-130 分支 → polish)。
> Play 后台和官网隐私页的操作归主人(12-02 起不再经大总管/主聊天);本项目负责出包签名、文案、隐私稿、数据安全底稿、宣传图。目标受众、数据安全、隐私政策和新包在同一次送审里一起改。
> 当前版本 **1.5.1(versionCode 10501)**:1.4.5 换应用图标 A;1.4.6 主页小院入口换黏土小院图标 + 「黏土小院」小牌、游戏内 Logo 换 Logo A(主人 12-02)。1.4.7 主页「用金币装修小院吧」的小手会点按、6 秒后淡出，打开过小院就不再出现(主人 12-02 晚报「小手不会动也不会消失」);1.4.8 小院调价，每件 700–1,800(原 500–5,200,主人 12-02);主人当晚要包，已签名(下表)。1.4.9 小院提示的手指尖改为落在小院图标上(主人 12-02「手指指歪了」),主人当晚说「出」,已签名(下表);801 过审后直接送审上线(主人 12-02)。1.5.0 小院页版式(金币栏移到标题下、价签放大、金币和价格成组居中;主人 12-02 看过页面说「打包吧」);1.5.1 小院摆件边缘修正(空院换成去掉院墙的同一张底图、休息角/大树 5 款空院专用重画、院墙 B/C 每区自动对位;主人 12-02 夜「几乎所有摆件都存在这个问题」),已签名(下表)。送审前再修问题版本号会往上走,以出包时的为准。1.1.9 签好的包(C:\work\block-signed\1.1.9)和 update-2、update-130 两份材料都作废,内容已并进本文。

| 材料 | 位置 | 状态 |
|---|---|---|
| AAB、SHA-256、versionCode | **已签名** `C:\work\block-signed\1.5.1\BlockSpree-1.5.1-10501-release-signed.aab`,1.5.1(10501),SHA-256 c0bccdd20513f2b560e405801d456407919b41f313389637bbafd4a9187661a9,26,567,367 字节，上传证书指纹一致;未签名 12eaecb0…、QA APK 4a582c0b…,核包全过;上传包 `C:\work\block-spree-store-upload\update-151`(79 文件)。1.5.0(100452af…)及更早作废不送 | **12-03 凌晨好了**(主人:处理完自己视觉核对没问题就打包;17 款 × 4 底图叠图 + 游戏真页面 12 张全景核对;605 单测 + yard/text/design-states/visual/ui 冒烟过;红米真机差异项同 1.4.5) |
| 版本说明(中英) | 本文第 1 节 | 好了 |
| 隐私政策新稿 | `store/privacy/next/privacy-{en,zh}.html`(1.4.2 稿:年龄段、儿童、只剩激励视频、统计、**崩溃上报**、小院统计、退款收回去广告) | 写好未上线,送审当天部署到官网,地址不变(第 2 节) |
| 数据安全 | `data-safety.csv` + 第 3 节 | 好了(比现在后台**新增「崩溃日志」**一类) |
| 申报依据表 | `declaration-basis.md` | 包体那一节出包后补 |
| no_ads 新说明 | 第 4 节 | 好了 |
| 审核说明新原文 | 第 5 节 | 好了 |
| 商店文案 15 种语言 | `store/listing.json`(简短说明 230 关、完整说明加定时炸弹和小院) | 好了;第 6 节对照 |
| 图标 A、置顶大图 | `store/icon_512.png`(图标 A,1.4.5);置顶大图 1024×500 = 5 张实机精修图里的「一块消三行」由 Codex 合成横版 + Logo A + 特效字 Combo ×2(`$ART_ROOT/brand/feature-landscape/feature_1024x500.png`,主人 12-02 看第 1 版后改了金线和特效字) | 图标好了;置顶大图主人 12-02 通过，进 `store/feature_graphic.png` |
| 宣传图 15 种语言 × 5 | 主人 12-02 定的 5 张实机精修图(落块摘星 / 一炸碎九格 / 一推清三排 / 小院完工啦 / 一块消三行)。简体中文用 Codex 带字原图；其余 14 种语言 = Codex 标题留空的母图(英文界面 / 繁体用中文界面，`$ART_ROOT/brand/gameplay-retouch/i18n/`)+ `scripts/store-retouch.mjs` 按 `scripts/store-retouch-titles.json` 排当地标题，出到 `.local/store-retouch/<语言>/P1–P5`;旧 v3 作废 | 主人 12-02 先通过(外语版嫌粗糙，精修记 ROADMAP 下一版);上传包 `C:\work\block-spree-store-upload\update-151\`(签名 AAB + icon_512 + 置顶大图 + screenshots\<Play 语言代码>\P1–P5) |

## 1. 版本说明(“此版本中的新功能”,≤500 字符)

en-US
```
• New: Time Bombs and 30 new levels (230 in all)
• New: decorate your own yard with the coins you earn
• A fresh new app icon
• Rewarded videos only: no more ads between levels
• A quick age question before the tutorial keeps ads suitable for everyone
• Bigger level-complete celebration, safer cloud saves, a Usage statistics switch
• Crash reports help us fix problems faster
• Lots of fixes
```

zh-CN
```
• 新玩法:定时炸弹,新增 30 关(共 230 关)
• 新功能:用赚来的金币装修你的小院
• 全新应用图标
• 只保留自愿观看的激励视频,关卡之间不再弹广告
• 教程前一个简单的年龄问题,让广告适合每一位玩家
• 过关庆祝更热闹、云存档更安全、设置里可开关“数据统计”
• 崩溃自动上报,方便我们更快修好
• 大量修复
```

其余 13 种语言用英文即可(Play 会对没有本地版本说明的语言显示默认语言)。

## 2. 隐私政策
- 新地址（路径不变，只换域名）：`https://www.tengdagames.com/games/block-spree/privacy/en/` 和 `/zh/`。1.1.8 起游戏设置页链到这里。旧站 `tengda-games-studio.pages.dev` 保留不删，在审的 801 和 Play 后台现在的隐私政策网址仍指向旧站；后台隐私政策网址在这次送审时一起改成新地址(主人操作)。
- 新稿和现行版的差别：
  - 标题改成 Block Spree: Puzzle Game;适用版本 1.4.2(10402)起;生效日期送审当天填(稿里是 `EFFECTIVE_DATE` 占位)。
  - 新增“崩溃上报(Firebase Crashlytics)”一节:和统计同一批玩家、同开同关,答年龄前只存本机,未满 18 或关统计就删,保存 90 天。
  - 统计事件加小院花费的金币和选的装饰;购买一节加“Play 不再列出去广告(如退款)时,隔至少一小时再查一次后收回”。
  - “出生年月和国家”整节换成“年龄段”：三档、教程前问、必须回答、只存本机；不再读 SIM 卡和网络国家。
  - 新增“儿童”一节：面向包括儿童在内的所有年龄；不向儿童要联系方式；没有聊天和分享；激励视频要玩家自己点；价格是真钱；可删除儿童误发的邮件。
  - 广告：只有激励视频，删掉插屏；未满 18 岁按儿童请求处理（不个性化、不用广告 ID、未达同意年龄标记、内容等级 G）；成人内容等级 T。
  - 统计：只对 18 岁及以上收集；欧洲经济区/英国/瑞士要在 Google 隐私表单里同意才收集；设置里有“数据统计”开关可关（1.1.6）；事件列表去掉插屏，加上教程开始、领取奖励。
  - 购买：在售 6 件；停售的两档金币包，以前下的单照常到账。
- **为什么现在不上线**：在审的 801 还有插屏、还问出生年月、还按 SIM 判断国家，现在换上新政策，线上包就和政策对不上。送审前一小时部署到公司官网的新路径(官网源码 /home/dev/tengda-website,由主人或主人指定的人部署;部署前先核对官网其它页面和线上一致),部署好再提交。

## 3. 数据安全
**结论:比现在后台多一类「应用信息和性能 → 崩溃日志」(收集=是、分享=否、可选、用途=应用功能+分析,来源 Firebase Crashlytics,只对 18 岁及以上且「数据统计」开着的玩家),其余六类保留,只补来源说明。**逐项见 `data-safety.csv`:
- 诊断信息:来源加 Crashlytics(可用内存/存储、是否 root)。
- 设备或其他 ID:18 岁及以上来源加 Crashlytics 安装 UUID;仍不取广告 ID(未满 18 不变)。
- 应用互动:来源说明加小院事件(花费的金币、选的装饰)。
- 购买记录:不新增收集;退款后游戏按 Play 已购列表收回去广告。
- 未满 18 岁:AdMob 按儿童请求处理,不取广告 ID;Firebase 统计和崩溃上报都不开(tests/age-matrix.test.ts 逐格验证;红米抽样时抓一次网络日志,确认答「12 岁及以下」后没有 Firebase 请求,写进申报依据表)。

表单是对整个应用填的,不分年龄,所以七种类型都要保留。同几种数据 AdMob 也在收,所以“必需”不改成“可选”(崩溃日志只有 Crashlytics 收,填可选)。后台“广告 ID”声明照旧选“是”(成人还在用)。

送审时请顺手核对三点:
1. 总问题“是否收集或分享用户数据”:是。
2. “传输是否加密”:是。
3. “是否提供删除数据的方式”:否。游戏没有账号,卸载即删;隐私政策里留了邮箱处理请求。

## 4. no_ads 商品的新说明
- 名称：No Ads（不变）。
- 说明（英文，≤200 字符）：
  ```
  Rewards that need a video are granted instantly, no video needed. Restore it with the same Google Play account.
  ```
- 中文对照：需要看视频的奖励直接领取，不用看视频。用同一个 Google Play 账号可以恢复。
- 现在后台还是旧句 “Removes interstitial ads. …”。1.1.1 起游戏已经没有插屏广告，这句必须改。

## 5. 审核说明新原文（应用访问权限说明 / 提交备注）
```
Free preview of all 6 in-app products (no purchase, no account, repeatable):
1. Open Block Spree and tap "Shop" in the bottom row, then the "Coins & Packs" tab.
2. Tap "Preview Paid Items Free" at the top, read the note, and tap "Start Preview".
   The game now plays on a temporary copy of your save. Nothing is charged.
3. Every product button now reads "Get Free". Tap any of the 6 products (Super Pack,
   No Ads, 600 / 3,400 / 7,500 / 15,500 Coins). Coins and boosters
   are added at once, exactly as after a purchase. No Ads makes every
   "watch a video" reward free.
4. Play any level to see the effect (coins in the top bar, boosters in the bottom row,
   no ads with No Ads).
5. To finish, tap "Exit Preview" on the card at the top of "Coins & Packs" (or close
   the app). Your original save comes back. You can start the preview again any time.

Age question: on first launch, before the tutorial, the game asks for an age group
(12 or under / 13-17 / 18 and over). It must be answered once; the game is identical for
every answer. Players under 18 get child-directed ad requests (non-personalised, no
advertising ID, content rated G) and no analytics. The only ads are rewarded videos the
player chooses to watch.
```

## 6. 商店文案：store/listing.json 与后台现有文案对照
后台现有文案由大总管 11-30 只读抄出（/tmp/block_store/play_listing_backend.txt）：只有 en-US 和 zh-CN，是 11-29 直接在后台写的。

| 字段 | 后台现有 en-US | 后台现有 zh-CN | listing.json（要填的） |
|---|---|---|---|
| 应用名称 | Block Spree: Block Puzzle | 方块消除 | Block Spree: Puzzle Game / Block Spree：方块消除 |
| 简短说明(listing.json 已改 230 关) | Drag blocks into place, clear rows and columns, and take on 200 puzzles. | 拖动方块，填满一行或一列就能消除。挑战 200 个关卡，或在无尽模式里刷新自己的纪录。 | Drag blocks, fill rows and columns, and clear 200 relaxing puzzle levels. / 拖动方块，填满整行整列即可消除，200 个轻松解压的关卡等你来玩。 |
| 完整说明 | 四段叙述：长条放哪的两种选择 → 200 关各有目标、提示和旋转 → 无尽模式 → 离线；含广告和可选内购 | 同英文的中文版 | 分条列表：200 关和新元素、不限时、无尽模式、五种道具、连消、签到/任务/三星宝箱、黏土画风、离线、15 种语言；激励视频自愿，去广告一次性购买 |

**结论：可以直接用 listing.json 覆盖，不用保留后台写法。**
- 另外 13 种语言都是从 listing.json 翻译的，en 和 zh 也用它，15 种语言说的才是同一件事。
- 后台两段说法都没讲到木箱、铁块、炸弹、星星方块、五种道具、定时炸弹和小院，也没讲签到、任务、三星宝箱；关卡数也已从 200 变成 230。listing.json 写全了，每条我都对过代码：200 关都不限时，五种道具都在。
- 后台结尾那句 “The game includes ads and optional in-app purchases / 游戏内含广告和可选内购”，listing.json 用最后一段代替了：激励视频自愿，去广告一次性购买。商店页本身会显示“含广告”和“应用内购买”标签，不用再写一遍。
- 两种语言的标题都改：英文 Block Spree: Puzzle Game，中文 Block Spree：方块消除（后台现在只有“方块消除”四个字）。
