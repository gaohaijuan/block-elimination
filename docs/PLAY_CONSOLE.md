# Google Play 后台申报(应用内容 + 数据安全)

2026-11-25 按 0.4.3 调试包(`dev.blockspree.debug`,SHA256 1c6152ed…)实测整理,给在 Play 后台填表的人照抄。依据的官方口径:
- AdMob 数据披露:https://developers.google.com/admob/android/privacy/play-data-disclosure(SDK 25.x:IP 地址、用户互动、诊断信息、设备与账号标识,用于广告、分析、防欺诈,TLS 加密)
- Firebase 统计数据披露:https://support.google.com/analytics/answer/11582702(应用实例 ID、广告 ID、掩码 IP 推粗略位置、内购事件、页面/会话)
- 数据安全表填写说明:https://support.google.com/googleplay/android-developer/answer/10787469

“我们选什么”是建议,打 ★ 的需要公司确认。最终答案由公司负责,隐私政策建议请律师过目。

## 1. 安卓权限(实测合并后的清单)

| 权限 | 来源 | 用途 | 后台要不要申报 |
|---|---|---|---|
| INTERNET、ACCESS_NETWORK_STATE | 广告、结算 | 联网 | 不用 |
| com.android.vending.BILLING | Play 结算库 8.3.0 | 内购 | 不用 |
| VIBRATE | 应用本身(0.5.3 起) | 落子/消除震动(设置里可关);没有它 WebView 不会震动 | 不用(普通权限,不弹窗) |
| com.google.android.gms.permission.AD_ID | AdMob | 广告 ID | **要**:“广告 ID”声明选“是”(见 §3) |
| ACCESS_ADSERVICES_AD_ID / ATTRIBUTION / TOPICS | AdMob(安卓隐私沙盒) | 广告 | 不用 |
| WAKE_LOCK、FOREGROUND_SERVICE | WorkManager(AdMob 自带) | 后台任务 | 不用:前台服务没有声明类型,不触发“前台服务”申报 |
| …DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION | androidx 自动生成 | 内部 | 不用 |

- **没有任何需要弹窗授权的危险权限**(位置、相机、存储、通讯录、通知都没有),玩家打开游戏不会被问权限。
- 对外开放的组件只有启动页,其余都是系统权限保护(BIND_JOB_SERVICE、DUMP)或不导出。
- 游戏自身的网页代码不连任何服务器(包里没有网址);进度、金币、内购到账记录都只存在手机里。联网的只有 Google 的 AdMob、UMP、Play 结算、Play 游戏服务(云存档),以及 0.7.9 起的 Firebase 统计(年龄允许才开,见 MOBILE.md「数据统计」)。

## 2. 广告(调试包实测)

- 只有 Google 公开测试 ID:App ID `ca-app-pub-3940256099942544~3347511713`,激励视频 `…/5224354917`,插屏 `…/1033173712`,并且以测试模式请求。包里没有正式 ID。
- 上线前要做(AdMob 用公司现有账号,方块消除单独建应用和广告位):
  1. 把正式 App ID 和两个广告位填进 `store-release.json`,用 `npm run mobile:release` 出正式包(0.4.4 起有构建拦截,见 MOBILE.md「正式包」);调试包继续用测试 ID。
  2. AdMob “隐私和消息”:建 **GDPR 消息**(欧洲经济区/英国/瑞士)和**美国州法规消息**。游戏已经接好 UMP,需要时设置里自动出现“隐私选项”。
  3. ★ AdMob “屏蔽控制”:最高广告内容分级建议设 **T(青少年)**,屏蔽赌博、约会等敏感类别,和下面的内容分级相称。

## 3. 应用内容(Play 后台 → 政策 → 应用内容)

| 项目 | 填什么 |
|---|---|
| 隐私政策 | ★ 公司放到公开网址后填入;同一网址写进 `store-release.json` 的 `privacyPolicyUrl`(须 https,`build:release` 会检查),应用设置页随即出现「隐私政策」一行,点开用手机浏览器打开。草稿:`docs/privacy-policy.md`(英文) |
| 广告 | **含广告**(只有激励视频;1.1.1 起没有插屏,801 还带插屏,“含广告”照旧勾) |
| 应用访问权限 | 全部功能无需特殊权限(没有登录) |
| 内容分级(IARC 问卷) | 类别“游戏 → 益智/解谜”。暴力、恐怖、性、粗口、毒品酒精、低俗幽默:全否;模拟赌博:否;**可用真钱购买的随机物品:否**(三星宝箱随机给 1 个道具,但只能靠玩出来,不能买);用户之间交流或分享内容:否;分享位置:否;**数字商品购买:是**;不受限的上网:否。预计结果:Everyone / PEGI 3 / IARC 3+,附“应用内购买” |
| 目标受众 | ★ 建议勾 **13–15、16–17、18 岁以上**,不勾 13 岁以下;“商店资料是否可能意外吸引儿童”选否。勾了 13 岁以下就要走“家庭”政策:只能投放面向儿童的广告、不能用广告 ID,广告收入明显下降,代码也要改 |
| 新闻应用 / 政府应用 / 金融功能 / 健康功能 | 都选“否 / 不适用” |
| **广告 ID** | **是**,用途勾:广告或营销、分析、防欺诈/安全与合规 |

## 4. 数据安全表

**总问题**
- 是否收集或分享所需类型的用户数据:**是**(来自 AdMob 和 Firebase 统计,0.7.9 起)。
- 所有数据传输是否加密:**是**(AdMob、Firebase 都是 TLS;游戏自己不上传任何东西)。
- ★ 是否提供删除数据的方式:建议**否**。没有账号,游戏数据只在手机里,卸载或清除应用数据就删掉了;广告 ID 可以在系统设置里重置或删除。隐私政策里仍然写了联系邮箱,方便处理隐私请求。
- 账号:游戏不能创建账号,所以不适用“删除账号”网址要求。

**数据类型**(只列要勾的;别的类型都不勾)

| Play 分类 → 类型 | 收集 | 分享 | 必需/可选 | 用途 | 来源 |
|---|---|---|---|---|---|
| 位置 → 粗略位置 | 是 | 是 | 必需 | 广告或营销、分析、防欺诈 | AdMob 用 IP 推位置;Firebase 用掩码 IP 推位置 |
| 应用活动 → 应用互动 | 是 | 是 | 必需 | 广告或营销、分析、防欺诈 | AdMob(启动、点击、视频播放);Firebase(页面、会话、我们埋的 level_start 等事件) |
| 应用信息和性能 → 诊断信息 | 是 | 是 | 必需 | 广告或营销、分析、防欺诈 | AdMob(启动耗时、卡顿率、耗电) |
| 设备或其他 ID | 是 | 是 | 必需 | 广告或营销、分析、防欺诈 | AdMob(广告 ID、应用集 ID);Firebase(应用实例 ID;清单已关 ADID 收集,不取广告 ID) |
| 财务信息 → 购买记录(后台叫「交易记录」) | 是 | 否 | 必需 | 应用功能、分析 | Firebase 自动记内购事件,我们的 purchase_granted 也带商品 ID;云存档里带内购到账记录 |
| 个人信息 → 用户 ID | 是 | 否 | 可选 | 应用功能 | Play 游戏服务登录身份(云存档按玩家账号存取);不登录 Play 游戏就没有 |
| 应用活动 → 其他操作 | 是 | 否 | 可选 | 应用功能 | 云存档的游戏进度(Play 游戏「已存游戏」,存在玩家 Google 账号下) |

- “分享”按保守口径勾:AdMob 把数据用于 Google 自己的跨应用广告,不算“服务提供商代处理”。Firebase 只作为我们的统计服务商,本身不算分享。
- **不勾**“财务信息 → 付款信息”:付款由 Google Play 直接向玩家收,游戏碰不到卡号。
- 个人信息只勾“用户 ID”(Play 游戏登录,云存档用):没有姓名、邮箱,游戏自己不建账号;Firebase 不设置用户 ID,Google 信号保持关闭。依据 Play 游戏服务数据披露:https://developer.android.com/games/pgs/data-collection
- 2026-11-29 已按上表在后台提交(七种数据类型)。0.7.9 起正式包带 Firebase 统计(项目 block-spree-660c6);Firebase 不用于广告(广告存储/广告用户数据/广告个性化都拒绝,Google 信号未开)。

## 5. 内购商品(Play 后台 → 一次性商品;id 一字不差,默认语言英文)
名称 ≤ 55 字、描述 ≤ 200 字。超值礼包的描述必须写 **Once per save**:限购按本机存档,卸载重装、清除数据或换机后可以再买,不能写成每个账号一次。游戏里礼包卡上的小角标“限购1次 / Limit 1”保留。

| id | 名称 | 描述(英文) | 中文对照 | 参考价 USD |
|---|---|---|---|---|
| coins_600 | 600 Coins | 600 coins for boosters and life refills in Block Spree. | 600 金币,可买道具和补体力 | 0.99 |
| coins_3400 | 3,400 Coins | 3,400 coins for boosters and life refills in Block Spree. | 3400 金币 | 4.99 |
| coins_7500 | 7,500 Coins | 7,500 coins for boosters and life refills in Block Spree. | 7500 金币 | 9.99 |
| coins_15500 | 15,500 Coins | 15,500 coins for boosters and life refills in Block Spree. | 15500 金币 | 19.99 |
| super_pack | Super Pack | 3,000 coins + 5 Hint, 5 Rotate, 5 Swap, 3 Bomb and 3 Bulldozer. New-player offer, available for 72 hours after first launch. Once per save. | 3000 金币 + 提示/旋转/换块各 5 + 炸弹/推土机各 3。首次启动后 72 小时内的新手优惠。每份存档限购一次 | 4.99 |
| no_ads | No Ads | Rewards that need a video are granted instantly, no video needed. Restore it with the same Google Play account.(1.1.1 起的说明;后台现在仍是旧句 "Removes interstitial ads. …",送 1.1.1 时改) | 去掉插屏广告;需要看视频的奖励直接领取;用同一个 Google Play 账号可恢复 | 3.99 |

- **已下架(用户 2026-11-29)**:coins_41500(49.99)、coins_89000(89000 金币,99.99)。后台两件的购买选项已「停用」(状态「无效」,有效购买选项 0),商品保留不删(删了 id 永远不能再用,停用随时可恢复)。游戏 1.0.8 起不显示、不查价;此前已付或待付款的这两种订单照样到账并 consume(`purchases.ts` 的 `RETIRED`)。801(0.8.1)还带这两张卡,Play 查不到价格就显示“暂不可用”、按钮置灰,点不了。

## 6. 审核免费路径(审核员不用个人账号付款)
**0.7.2 起首选:游戏内「付费商品预览」**(统筹 2026-11-27:一次性优惠码只能兑一次,审核员看不了反复的去广告等权益)。任何人都能进,可重复,免费,不发起真实购买,1.0.8 起 6 件商品(801 为 8 件)都能看到到账和权益效果;用临时存档,退出或关闭游戏就恢复原进度。规则见 SYSTEMS.md §5。给审核员的英文步骤:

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
```

0.6.6 的核对结果(下面两条仍然有效):不用改包,有两条路;许可测试不算(只对后台“许可测试”名单里的账号有效,审核员的账号我们不知道)。

1. **不付款也能看到卖的全部内容**。在售商品(1.0.8 起 6 个)卖的是金币、道具和去广告,金币和道具在游戏里都能免费拿到:
   - 金币:过关奖励、每日任务、每日签到、商城“免费金币”(看视频);
   - 道具:用金币买,或看视频领。
   商城 → Coins & Packs 里点任一商品,都会弹出 Google Play 付款页,显示商品名和当地价格;直接关掉,不扣钱也不发货。
   只有买了“去广告”之后的状态(看视频的奖励直接领)看不到,要靠购买或第 2 条的兑换码。
2. **Play 优惠码(一次性兑换码)**。
   - 怎么建:Play 后台 → 营利 → 推广代码(菜单名以后台为准),给 8 个一次性商品各建一次性兑换码。
   - 限制:每季度一共 500 个,季末作废;商品必须是“有效”状态。
   - 兑换方式一,在 Play 商店兑换:头像菜单 → 付款和订阅 → 兑换代码,或打开 `https://play.google.com/redeem?code=<兑换码>`。兑换后打开或回到游戏即自动到账,只到一次。金币包和超值礼包随后 consume;去广告 acknowledge,之后可用“恢复购买”恢复。
   - 兑换方式二,在游戏里兑换:点商品 → Play 付款页 → 付款方式旁的下拉 → 兑换代码。超值礼包只在首次启动后 72 小时内显示,过了时间就改用方式一。
   - 为什么游戏外兑换的单也会到账:游戏在启动、回到前台(切后台再回来、从 Play 商店回来)、进商城、点“恢复购买”时都会向 Play 查已购订单。
   - 电脑上的回归测试:`npm run test:store` 第 10 段。在售商品各兑换一个码(另加一张已下架的 89000 金币旧单,照样到账一次),冷启动后各到账一次,再次冷启动不重发;游戏在后台时兑换,回到游戏到账一次。去掉启动时的查询,这段会失败。

给审核员的说明写在哪里(应用内容 → 应用访问权限的说明,或提交备注),由统筹决定。

## 7. 云存档:Play 游戏服务(0.7.4 起,统筹在后台设置)
游戏用 Google Play 游戏服务的「已存游戏」做云存档(MOBILE.md「云存档」)。后台没设置之前,游戏照常运行,设置页不显示云存档这一行。设置步骤:
1. Play Console → 方块消除(com.tengdagames.blockspree)→ 发展 → Play 游戏服务 → 设置和管理 → 配置。选「否,我的游戏没有使用 Google API」,新建 Play 游戏服务项目,名称 Block Spree。
2. 在属性里打开「已存游戏」(Saved games)。
3. 凭据 → 添加 Android 凭据。包名 com.tengdagames.blockspree;SHA-1 分别填「应用签名密钥」(Play Console → 测试与发布 → 应用完整性)和「上传密钥」两份证书指纹,各建一条凭据。
4. 测试人员:项目发布之前,只有名单里的账号能登录。把测云存档用的 Google 账号加进去。
5. 把项目 ID 交给开发(配置页上的一串数字)。由开发填进 `store-release.json` 的 `playGamesProjectId`,出下一个候选。
6. 正式发布时,在 Play 游戏服务里也点「发布」。
- 测试只能用 Play 内测轨道下载的包。调试包的包名是 dev.blockspree.debug,和项目不符,登录不了。
- 数据安全表:存档由 Google Play 游戏保存在玩家的 Google 账号下,我们的服务器不接收任何数据;按 §4 勾「用户 ID」和「其他操作」(收集、不分享、可选、应用功能)。

## 7b. 年龄与广告(0.7.6 起,docs/ADS_AGE.md)

- 应用内容 › 目标受众和内容:13–15、16–17、18+(不含 13 岁以下)。游戏首次进主页问一次出生年月(中立、可跳过);未满 13 和未知年龄不初始化广告 SDK。
- 数据安全:出生年月只存在手机本地(`wood-blocks.age.v1`),不上传、不进云存档,不算"收集";国家取自 SIM/网络,只在本机判定,也不上传。
- 广告素材上限:成人请求设 T(和 AdMob 后台一致);青少年(0.8.6 起只在英国)按儿童对待:CHILD 待遇 + 素材 G(不个性化、不传广告 ID、不用第三方广告服务)。

## 8. 还缺的(公司提供)
1. ~~隐私政策公开网址~~ 已上线(2026-11-28):https://tengda-games-studio.pages.dev/games/block-spree/privacy/en/ 与 /zh/,源文件 store/privacy/。
2. 在公司现有 AdMob 账号下建方块消除 Android 应用、两个广告位、GDPR 和美国州法规消息。
3. ~~Firebase 项目和 `google-services.json`~~ 已建(2026-11-28,block-spree-660c6,0.7.9 接入;AdMob 已关联)。
4. 正式包名;Play 后台按 SYSTEMS.md §5 建 8 个一次性商品。
