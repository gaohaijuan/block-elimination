# 广告和统计按年龄分档(1.1.2 起按工作室统一规则)

依据:工作室技能 game-studio-pipeline 07 第 2–3 节、08 第 2 节、11 第 4.4 节(用户 2026-11-29 定,所有项目统一);Google Play 家庭政策 https://support.google.com/googleplay/android-developer/answer/9893335 ("混合受众应用必须设置中性年龄筛查,确保儿童只看到非个性化广告");目标受众页 https://support.google.com/googleplay/android-developer/answer/9867159 。代码:`src/services/ad-eligibility.ts`(规则,纯函数)、`src/services/admob.ts`(会话)、`android/.../AdConsentPlugin.java`(UMP、请求设置)、`src/ui/game.ts` `drawAgeAsk`(年龄屏)。

0.7.6–1.1.1 的旧做法(问出生年月、可以跳过、跳过和未满 13 不出广告、13–17 只在规则表里的国家出广告、按 SIM 和网络判断国家)在 1.1.2 删掉。

## 1. 年龄怎么问
- **三档、同大同色、无默认、不能跳过**:「12 岁及以下」「13–17 岁」「18 岁及以上」三个奶油色按钮,点哪个就是哪个;返回键不关掉它。页面上不写任何年龄门槛,答完不提示结果(三档玩到的游戏完全一样,孩子没有动机选大)。
- **什么时候问**:新装第一次打开,**在教学之前**(用户 2026-11-29 定;技能的硬条件是"第一次可能出广告或开统计之前"),盖在教学棋盘上,答完直接进教学。教学标记在教学那一块放下后才写(1.3.4 起;之前教学一打开就写,停在年龄题退出的新玩家下次直接跳过教学,Codex 复审 12-01 第 15 条)。升级上来、已看过教学的旧档在首次进主页时问。
- **只问一次**:答过就不再问,设置里没有修改入口。存 `wood-blocks.age.v1`(`{ v: 2, band }`),只在本机,不进云存档。
- **旧记录**:1.1.1 及以前答过出生年月的按当时算出的档继续用(出生当月算小一岁),不再问;以前点了跳过的会再问一次。
- 测试包的「广告同意诊断」页有「清除年龄，重新询问」;正式包没有(`npm run mobile:check` 查)。

## 2. 谁看什么
| 玩家选的 | 广告 | 统计 | 同意(UMP) | 其它 |
|---|---|---|---|---|
| 还没答 | 不请求,SDK 不启动 | 不收 | 不走 | — |
| 12 岁及以下 | **儿童待遇**:CHILD + 素材上限 G(不个性化、不传广告 ID、不用第三方广告服务) | 不收 | 请求带 TFUA=true(未达同意年龄),不出同意表;UMP 更新成功后,没有同意也照常请求(欧洲 Google 出"有限广告")。**免表单 ≠ 更新失败**:更新本身失败、SDK 里也没有放行的旧状态(`canRequestAds`)时,本次不初始化、不加载,下次看广告再试(1.2.4 起,Codex 复审 12-01 第 5 条) | 不自动弹限时礼包和倒计时促销(游戏本来就没有自动弹出的,超值礼包倒计时只在玩家自己打开的商城里) |
| 13–17 岁 | 同上,**不分国家** | 不收 | 同上 | — |
| 18 岁及以上 | 素材上限 T,不设年龄待遇 | 按 08 第 2 节:欧洲以外自动开;欧洲经济区/英国/瑞士跟随 UMP(拒绝第 1 项就不开);设置「数据统计」可关(1.1.6 起,MOBILE.md「数据统计」) | 欧洲经济区/英国/瑞士按 UMP,`canRequestAds` 才加载 | — |
- 每次设置后读回 SDK 实际持有的值(儿童 G + CHILD,成人 T + UNSPECIFIED),对不上就不初始化、不加载。
- UMP 的 TFUA 不会传给广告 SDK,所以广告请求的 CHILD 待遇由 `configure` 自己设。
- 想让 13–17 改用 TEEN 待遇换收入属于法律尺度判断,要先问用户。

## 3. 执行顺序
1. 启动:广告 SDK 一点不跑(清单 `tools:node="remove"` 去掉 `MobileAdsInitProvider` 和三个 `ACCESS_ADSERVICES_*` 权限)。没答年龄就到此为止。
2. 答了年龄:马上开始(不用等下次启动)。儿童:UMP 更新带 TFUA(更新失败又没有放行的旧状态就停,下次再试)→ 设 CHILD + G → 初始化。成人:UMP 更新 → 需要时弹同意表 → `canRequestAds` 才继续 → 设 T → 初始化。初始化走自己的 `AdConsentPlugin.initialize`:同一次原生调用里先设好待遇和素材上限再 `MobileAds.initialize`,之后读回核对;**不用 AdMob 插件的 `initialize`**,它会在启动 SDK 前用一份新配置整个替换掉(没有 CHILD)(1.2.5 起,Codex 复审 12-01 第 6 条)。
3. 之后每次请求前核对设置与当前资格一致,不一致先重设;同意流程等待中资格变了就不初始化。
4. 只有激励视频(1.1.1 起没有插屏),玩家自己点才看。

## 4. Play 后台目标受众(送审时一起改)
- 方块消除的商店图标、宣传图是黏土卡通、鲜艳方块和圆体字,按技能 11 第 4.4 节属于"吸引儿童":目标受众勾 **9–12、13–15、16–17、18+**,"是否吸引儿童"选**是**,进入家庭政策范围(广告只用 Families 认证 SDK 即 AdMob、儿童请求 CHILD + G、激励广告玩家主动点、商品价格写清真钱、隐私政策写儿童一节)。
- **时机**:目标受众必须和在审/在线包的行为一致。801 在审期间不单独改后台;和实现这套规则的版本(1.1.2 起)一起送审时再改,隐私政策和数据安全同一版一起改。

## 5. 依赖(0.7.6 实际)

| 组件 | 版本 | 说明 |
|---|---|---|
| play-services-ads | **25.5.0**(原 24.7.0) | 25.3.0 起有 `RequestConfiguration.Builder.setAgeRestrictedTreatment(AgeRestrictedTreatment.TEEN)`;25.5.0 要求 minSdk 24(本游戏 0.7.4 起已是 24) |
| user-messaging-platform(UMP) | **4.0.0**(原 3.2.0) | play-services-ads 25 带的版本;AdConsentPlugin 用到的接口在 4.0.0 不变 |
| @capacitor-community/admob | 7.2.0(不变) | 用 `variables.gradle` 的 `playServicesAdsVersion` 按 25.5.0 编译;它用的接口(RewardedAd、InterstitialAd、RequestConfiguration 旧 setter)在 25.x 仍在,编译通过(只有它没用到的横幅代码有弃用警告) |
| Kotlin(编译插件用) | **2.3.21**(插件默认 2.1.20) | play-services-ads 25.x 的元数据是 Kotlin 2.3,2.1 读不了(25.3.0/25.4.0 同样);`variables.gradle` 的 `kotlin_version` 统一给 AdMob 插件和 Capacitor;运行时 kotlin-stdlib 统一到 2.3.21 |
| Play Billing / Play Games | 8.3.0 / 22.1.0(不变) | — |

核实方法:`cd android && ./gradlew :app:dependencies --configuration releaseRuntimeClasspath`(0.7.6 实际解析:play-services-ads 25.5.0、UMP 4.0.0、kotlin-stdlib 2.3.21)。正式包检查 `npm run mobile:check` 多三项:正式包有年龄问询、没有测试国家开关、dex 里有 `setAgeRestrictedTreatment` 与 AdConsentPlugin。

## 6. QA(测试包 = Google 测试广告位)
- 设置 →「广告同意诊断」:「年龄与资格」一行(状态 · 档 · 放行 child/adult 或不请求 · 统计开关);「清除年龄，重新询问」(清掉年龄记录并重启页面,马上再问);日志里能看到 `consent.update underAge`、`consent: under age, no form`、`ads.configure child -> rating=G treatment=CHILD`、`ads blocked: age not asked`。
- 逐档准备:清除年龄 → 分别点三档 → 看日志和激励入口:12 岁及以下、13–17 岁:入口在,看视频正常,没有同意表,日志 CHILD + G;18 岁及以上:欧洲测试地区出同意表,日志 T;未答:没有任何 ads.initialize。
- 去广告 + 任何一档:入口在且免看直接领。
- 正式包没有诊断页和清除年龄;`npm run mobile:check` 查正式包有三档年龄门(带 underAgeOfConsent)、没有清除年龄。

## 1.2.0 统一规则复核(大总管 12-01,基准 12 第 26 条)
- 1.1.2 起已是统一规则:未满 18(12 岁及以下、13–17)一律 CHILD + G,所有地区一样,UMP 按未达同意年龄请求(不弹表、不因没同意停广告),不开统计、不开崩溃上报;18+ 才按同意、上限 T。0.8.6 的英国逐国表、SIM/网络读国家、TEEN 分支均已删除;1.2.0 清掉了残留注释和原生代码里的 `teen` 变量名。
- 假桥矩阵测试 `tests/age-matrix.test.ts`:未答 / 12 岁及以下 / 13–17 / 18+ × 欧洲 / 非欧洲 × 同意 / 拒绝,逐格断言 UMP 调用、SDK 最终设置(treatment、rating)、SDK 启动参数、是否请求广告、统计模式和崩溃上报开关。
