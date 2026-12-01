# 过审后第一个更新：交给大总管的材料

> 2026-11-30 编写。正式版 801 (0.8.1) 过审后，第一个更新由大总管在 Play 后台改；本项目负责出包、出图、文案、隐私政策。
> 目标受众、数据安全、隐私政策和新包在同一次送审里一起改（工作室基准 11 第 4.4 节）。
> 当前版本 **1.1.9（versionCode 10109）**：1.1.8 的内容（游戏内隐私政策链接改到公司官网 www.tengdagames.com）+ 应用图标换回 S2（用户 12-01）。1.1.8、1.1.7 作废，不送。送审前如果又修了问题，版本号会往上走，以出包时报给项目窗口的为准。

| 材料 | 位置 | 状态 |
|---|---|---|
| AAB、SHA-256、versionCode | `C:\work\block-signed\1.1.9\BlockSpree-1.1.9-10109-release-signed.aab`，SHA-256 120f5b61c2b7c056…8fca4df7，versionCode 10109 | 好了（12-01 签名，C:\Vault 上传密钥，证书一致）。商店 512 图标同时换 `C:\work\block-spree-store-upload\icon_512_s2.png`。1.1.8、1.1.7 作废 |
| 版本说明（中英） | 本文第 1 节 | 好了 |
| 隐私政策新稿 | `store/privacy/next/privacy-{en,zh}.html` | 写好未上线，送审当天部署，地址不变（第 2 节） |
| 数据安全 | `data-safety.csv` + 第 3 节 | 好了 |
| 申报依据表 | `declaration-basis.md` | 好了；包体那一节出包后补 |
| no_ads 新说明 | 第 4 节 | 好了 |
| 审核说明新原文 | 第 5 节 | 好了 |
| 文案差异对照 | 第 6 节 | 英文好了；中文要在后台复制现有文案再对 |
| 图标、置顶大图、15 种语言宣传图、商店文案 | `C:\work\block-spree-store-upload\` | 好了（大总管 11-30 批准） |

## 1. 版本说明（“此版本中的新功能”，≤500 字符）

en-US
```
• A fresh new app icon
• Rewarded videos only: no more ads popping up between levels
• A quick age question before the tutorial keeps ads suitable for everyone
• A bigger level-complete celebration with new sounds and vibration
• Safer cloud saves when you play on more than one phone
• A Usage statistics switch in Settings
• Lots of small fixes
```

zh-CN
```
• 全新应用图标
• 只保留自愿观看的激励视频，关卡之间不再弹出广告
• 教程前一个简单的年龄问题，让广告适合每一位玩家
• 过关庆祝更热闹，新音效和振动
• 多台手机游玩时，云存档更安全
• 设置里新增“数据统计”开关
• 大量小修复
```

其余 13 种语言用英文即可（Play 会对没有本地版本说明的语言显示默认语言）。

## 2. 隐私政策
- 新地址（路径不变，只换域名）：`https://www.tengdagames.com/games/block-spree/privacy/en/` 和 `/zh/`。1.1.8 起游戏设置页链到这里。旧站 `tengda-games-studio.pages.dev` 保留不删，在审的 801 和 Play 后台现在的隐私政策网址仍指向旧站；后台网址由项目窗口在过审后改成新地址。
- 新稿和现行版的差别：
  - 标题改成 Block Spree: Puzzle Game；适用版本 1.1.9（10109）起；生效日期送审当天填（稿里是 `EFFECTIVE_DATE` 占位）。
  - “出生年月和国家”整节换成“年龄段”：三档、教程前问、必须回答、只存本机；不再读 SIM 卡和网络国家。
  - 新增“儿童”一节：面向包括儿童在内的所有年龄；不向儿童要联系方式；没有聊天和分享；激励视频要玩家自己点；价格是真钱；可删除儿童误发的邮件。
  - 广告：只有激励视频，删掉插屏；未满 18 岁按儿童请求处理（不个性化、不用广告 ID、未达同意年龄标记、内容等级 G）；成人内容等级 T。
  - 统计：只对 18 岁及以上收集；欧洲经济区/英国/瑞士要在 Google 隐私表单里同意才收集；设置里有“数据统计”开关可关（1.1.6）；事件列表去掉插屏，加上教程开始、领取奖励。
  - 购买：在售 6 件；停售的两档金币包，以前下的单照常到账。
- **为什么现在不上线**：在审的 801 还有插屏、还问出生年月、还按 SIM 判断国家，现在换上新政策，线上包就和政策对不上。送审前一小时由我部署到公司官网的新路径（等项目窗口通知；部署前先核对官网其它页面和线上一致），部署好告诉项目窗口，再提交。

## 3. 数据安全
**结论：七种数据类型和现在后台里填的一样，不用增删。**这次变的只是谁会被收集：
- 未满 18 岁：AdMob 按儿童请求处理，不取广告 ID；Firebase 统计不开。
- 18 岁及以上：和现在一样。

表单是对整个应用填的，不分年龄，所以七种类型都要保留。1.1.6 起统计可在设置里关掉，欧洲还要先同意；但同几种数据 AdMob 也在收，所以“必需”不改成“可选”。后台“广告 ID”声明也照旧选“是”，因为成人还在用。逐项见 `data-safety.csv`。

送审时请顺手核对三点：
1. 总问题“是否收集或分享用户数据”：是。
2. “传输是否加密”：是。
3. “是否提供删除数据的方式”：否。游戏没有账号，卸载即删；隐私政策里留了邮箱处理请求。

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
| 简短说明 | Drag blocks into place, clear rows and columns, and take on 200 puzzles. | 拖动方块，填满一行或一列就能消除。挑战 200 个关卡，或在无尽模式里刷新自己的纪录。 | Drag blocks, fill rows and columns, and clear 200 relaxing puzzle levels. / 拖动方块，填满整行整列即可消除，200 个轻松解压的关卡等你来玩。 |
| 完整说明 | 四段叙述：长条放哪的两种选择 → 200 关各有目标、提示和旋转 → 无尽模式 → 离线；含广告和可选内购 | 同英文的中文版 | 分条列表：200 关和新元素、不限时、无尽模式、五种道具、连消、签到/任务/三星宝箱、黏土画风、离线、15 种语言；激励视频自愿，去广告一次性购买 |

**结论：可以直接用 listing.json 覆盖，不用保留后台写法。**
- 另外 13 种语言都是从 listing.json 翻译的，en 和 zh 也用它，15 种语言说的才是同一件事。
- 后台两段说法都没错，但没讲到木箱、薄冰、炸弹、星星方块和五种道具，也没讲签到、任务、三星宝箱。listing.json 写全了，每条我都对过代码：200 关都不限时，五种道具都在。
- 后台结尾那句 “The game includes ads and optional in-app purchases / 游戏内含广告和可选内购”，listing.json 用最后一段代替了：激励视频自愿，去广告一次性购买。商店页本身会显示“含广告”和“应用内购买”标签，不用再写一遍。
- 两种语言的标题都改：英文 Block Spree: Puzzle Game，中文 Block Spree：方块消除（后台现在只有“方块消除”四个字）。
