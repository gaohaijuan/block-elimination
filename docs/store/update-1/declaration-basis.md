# 方块消除 Android:申报依据表 v1.1.8(code 10108)

> 用途:给隐私政策、Play「数据安全」「广告 ID」「广告」「目标受众」「内容分级」各项申报提供依据。只写本版包里实际启用的内容,和在审的 801(0.8.1)写差异。
> 标记:✅ 已在包或代码里核实 · 📄 依据官方文档 · ❓ 待出包后补。编写日期:2026-11-30。

## 0. 版本与包体
- **1.1.8(10108)**:只把游戏内隐私政策链接从旧站 tengda-games-studio.pages.dev 换到公司官网 https://www.tengdagames.com/games/block-spree/privacy/en/(路径不变),中文游戏打开 /zh/,其余 /en/;核包加了“两个新地址都在、没有旧站地址”一项。签名包路径、SHA-256 和真机复验(设置页隐私政策链接)出包后补。❓ 1.1.7 作废,下面 1.1.7 的条目留作依据(1.1.8 只改链接,其余不重测)。
- 版本 1.1.7,versionCode 10107;分支 polish。✅
- 上架包(已签名):Windows `C:\work\block-signed\1.1.7\BlockSpree-1.1.7-10107-release-signed.aab`,26,096,918 字节,SHA-256 `76f12367b11204e2d1afffd2b2a5336a009f8b5bea6021b5b80908b8675a4e09`;jarsigner -verify:jar verified;签名证书 SHA-256 DC:53:40:A4:…:B7:7C 与上传证书一致。✅
- 未签名 AAB SHA-256 `d7ccd7bf…`;QA 包 SHA-256 `ef387040…`(/tmp/block-spree-1.1.7)。✅
- 核包:`npm run mobile:check` 全部通过(正式包 6 件商品、版本 1.1.7、三档年龄题、没有测试用清除年龄、有年龄待遇设置、Firebase 默认关、无广告 SDK 启动 provider、隐私政策入口等)。✅
- **红米真机(2026-11-30,QA 包 1.1.7)**:非欧洲成人:游戏授予 analytics_storage 后开收集,事件上传;设置「数据统计」关 → 收集关 + analytics_storage 拒绝,再开恢复;欧洲测试地区:拒绝 → gdpr=1 storage=0,收集关,游戏不授予;同意 → storage=1,收集开,游戏仍不授予(Firebase 自己读 TCF);撤回 → 收集关。AdMob 后台「欧洲法规 → 设置」里“为广告用途 / 为数据分析用途启用意见征求模式”两项都已勾选(只读核对)。✅

## 1. 和 801 的差异(影响申报的)
1. **去掉插屏广告**(1.1.1)→ 只剩玩家自己点的激励视频;no_ads 商品说明要改;隐私政策广告一节改。✅ `src/services/admob.ts`
2. **年龄题改三档**(1.1.2):12 岁及以下 / 13–17 / 18+,教程前问,必须答,无默认,只存本机 → 未满 18 一律儿童待遇广告、不开统计;不再读 SIM 和网络国家。✅ `src/services/ad-eligibility.ts`、`src/ui/game.ts` drawAgeAsk、docs/ADS_AGE.md
3. **目标受众**:由 13+ 改为 9–12 / 13–15 / 16–17 / 18+,"吸引儿童"选是(依据见第 7 节)。
4. **下架两档高价金币包**(1.0.8):在售 6 件;审核说明改 6 件;停售的两件以前下的单照常到账。✅ `src/services/purchases.ts` RETIRED
5. **统计事件**(1.0.9):level_start/level_end 带 level_name 和 success,新增 tutorial_begin、reward_granted;只对 18+ 发送。✅ `track(` 调用点
6. **欧洲统计同意**(1.1.6):欧洲经济区/英国/瑞士的成人跟随 UMP,拒绝 TCF 第 1 项就不开,代码不自己授予 analytics_storage;其他地区自动开;设置「数据统计」开关(只对 18+ 显示,默认开)可关;清单 analytics_storage 默认拒绝。✅ `src/services/analytics.ts` analyticsPlan、`AdConsentPlugin.java` 读 TCF 两个键、统计冒烟第 7–8 段、单测 tests/analytics.test.ts
7. **正式包去掉测试用的“清除年龄”按钮文字**(1.1.7):1.1.2 起这段只在测试包能进的诊断页文字留在了正式包代码里(进不去,但核包查出);移进只在测试包编译的代码块。✅ `npm run mobile:check` “no QA age reset”
8. **隐私政策链接改到公司官网**(1.1.8):`store-release.json` privacyPolicyUrl → www.tengdagames.com,路径不变;中文游戏打开 /zh/,其余 /en/;不影响申报项。✅
9. 新图标(1.1.5)、过关庆祝和音效(1.0.5/1.0.6)、云存档加固(0.8.9–1.0.7):不影响申报。

## 2. 清单与权限 ✅(docs/PLAY_CONSOLE.md 第 1 节,1.1.x 未增减)
| 权限 / 组件 | 来源 | 用途 | 与 801 |
|---|---|---|---|
| INTERNET | Capacitor | 广告、统计、云存档、内购 | 不变 |
| com.android.vending.BILLING | Play 结算库 | 内购 | 不变 |
| com.google.android.gms.permission.AD_ID | play-services-ads | 成人广告 | 不变(儿童请求设 CHILD,不用广告 ID) |
| VIBRATE | 游戏 | 手感振动 | 不变 |
| ACCESS_ADSERVICES_* ×3 | play-services-ads | — | 0.8.5 起清单删除,不变 |
- 启动时运行的 provider:没有 MobileAdsInitProvider(0.8.5 起删除)。✅

## 3. 第三方 SDK 与数据
| SDK | 版本 | 何时启动 | 收集的数据 | 用途 | 是否共享 |
|---|---|---|---|---|---|
| Google Mobile Ads | 25.5.0 | 答完年龄后 | IP(推粗略位置)、应用/广告互动、诊断;成人另有广告 ID 和应用组 ID,儿童请求不取广告 ID 📄 | 广告、衡量、防欺诈 | 与 Google(按“分享”勾) |
| UMP | 4.0.0 | 答完年龄后 | 同意状态;儿童请求带 TFUA | 合规 | — |
| Play Billing | 8.3.0 | 进商城/启动查已购 | 商品 ID、购买状态、交易 ID(Google 处理付款) | 内购 | — |
| Play 游戏服务 v2 | 22.1.0 | 已登录 Play 游戏时 | 玩家身份、已存游戏 | 云存档 | — |
| Firebase Analytics | 见 package.json | 答 18+ 之后;欧洲经济区/英国/瑞士还要 UMP 同意(TCF 第 1 项);设置可关 | 应用实例 ID、事件、自动收集的设备与会话信息、掩码 IP 推位置;不取广告 ID,广告信号全关,Google 信号关 📄 | 分析 | Firebase 作服务商,不算分享 |
- 游戏自身:无账号、无自建服务器;进度存本机和玩家自己的 Play 游戏存档;不收集姓名、邮箱、精确位置、通讯录。✅

## 4. 年龄与广告规则 ✅(docs/ADS_AGE.md 第 1–3 节)
| 玩家选的 | 广告 | 统计 |
|---|---|---|
| 还没答 | SDK 不启动 | 不收 |
| 12 岁及以下 / 13–17 | CHILD + 内容上限 G,UMP 带 TFUA,不出同意表 | 不收 |
| 18 岁及以上 | 内容上限 T,欧洲经济区/英国/瑞士按 UMP 同意 | 收 |
- 每次设置后读回 SDK 实际持有的值,对不上就不初始化、不加载。

## 5. 数据安全表
见同目录 `data-safety.csv`:七种类型不变,只是“来源”一栏按年龄分开写。

## 6. 隐私政策需要改的句子
见 `store/privacy/next/privacy-{en,zh}.html` 和 README 第 2 节的差异清单。

## 7. 内容分级与目标受众
- **内容分级(IARC)不用重填**:没有暴力、赌博、聊天、分享位置;三星宝箱的随机道具只能玩出来、不能用真钱买;数字商品购买:是。结果仍为 Everyone / PEGI 3 / IARC 3+。✅
- **目标受众改成 9–12、13–15、16–17、18+,“商店资料是否可能吸引儿童”选是**。依据:
  1. 📄 Play 目标受众与内容页(answer/9867159):商店资料的图标、宣传图如果“可能吸引儿童”,要如实申报。我们的图标和宣传图是黏土卡通、鲜艳方块、圆体大字,按工作室基准 11 第 4.4 节属于吸引儿童,继续勾“只面向 13+”有被判失实的风险。
  2. 📄 Play 家庭政策(answer/9893335):混合受众应用要有中性年龄筛查,儿童只看非个性化广告。包里对应的行为:
     - 年龄三档、样式相同、无默认、不提示门槛、必须答;
     - 未满 18 一律 CHILD + G,不用广告 ID,不开统计;
     - 广告只用 AdMob(Families 自认证 SDK),只有玩家主动点的激励视频;
     - 商城价格是真钱,购买走 Play 结账。
  3. 为什么连 13–17 也按儿童处理:部分地区 13–15、16–17 也算儿童(answer/9867159),统一按儿童待遇最保守。要改用 TEEN 待遇换收入,属于法律尺度判断,须先问主人。
- 9 岁以下不勾:游戏要读规则、规划落点,不是为幼儿设计的。

## 8. 待决定 ❓
- 欧洲统计同意已在 1.1.6 补上,红米三种情况已验证(第 0 节)。
