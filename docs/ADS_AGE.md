# 广告按年龄 × 地区分档(统筹 #26,0.7.6 起)

依据:Google Play 家庭政策 https://support.google.com/googleplay/android-developer/answer/9867159 ;Google 移动广告 SDK 版本说明 https://developers.google.com/admob/android/rel-notes (25.3.0 新增 `setAgeRestrictedTreatment`)。拟定受众 13–15、16–17、18+;首发 Play 海外全部 + 其他国家/地区(中国大陆除外)。代码:`src/services/ad-eligibility.ts`(规则)、`src/services/admob.ts`(会话)、`android/.../AdConsentPlugin.java`(国家、请求设置)、`src/ui/game.ts` `drawAgeAsk`(年龄屏)。

## 1. 年龄怎么问

- **中立、可跳过**:商店版首次进主页(新装,或升级上来的旧档)弹一次「你的出生年月」。开始时什么都没选;先选年代(1920–29 … 2020–26),再选年份,再选月份,「确定」才可点;「跳过」随时可点;「重选」清空。页面上不写任何年龄门槛,答完不提示结果。
- **只问一次**:答过就不再问、不能改(防止反复改年龄);跳过的可以在设置里「出生年月 · 未填写」补答。存 `wood-blocks.age.v1`,只在本机,不进云存档。
- **出生月当月算小一岁**(只知道月份,生日按该月最后一天算)。
- **旧档**:没有年龄记录 = 未知;存档、去广告、已购全部保留(去广告的入口照样免看直接领)。

## 2. 国家怎么定

- SIM 卡国家 + 移动网络国家(Android `TelephonyManager`,不需要权限)。两个一致,或只有一个 → 用它;**不一致(漫游)或都没有(只连 Wi-Fi 的平板)→ 未知**。
- 不看商店语言、币种、Play 账号国家、IP。中国大陆或不认识的代码按"没有规则"处理。
- 每次启动读一次,**从后台回到前台再读一次**;变了就重判(见第 4 节)。

## 3. 谁能看广告

| 年龄 | 国家 | 结果 | SDK 设置 |
|---|---|---|---|
| 未知(跳过 / 没问过 / 记录坏了) | 任意 | **不初始化、不预加载、不展示**;广告入口隐藏,游戏和基础领取照常 | — |
| 未满 13 | 任意 | 同上 | — |
| 13–17 | 未知 | 同上 | — |
| 13–17 | 不在下表 | 同上 | — |
| 13–17 | 在下表,但未到该国门槛 | 同上 | — |
| 13–17 | 在下表且到门槛 | 放行,仍要 UMP 同意(canRequestAds) | **CHILD 待遇 + 素材上限 G**(不个性化、不传广告 ID、不用第三方广告服务);不再设旧的 TFUA/TFCD |
| 18+ | 任意(含未知) | 按 UMP 同意 | 素材上限 T,待遇 UNSPECIFIED |

每次设置后读回 SDK 实际持有的值(青少年 G + CHILD,成人 T + UNSPECIFIED),对不上就不初始化、不加载。

**下表(`TEEN_MIN_AGE`)= 青少年可看广告的最低年龄**。用户 2026-11-29 定按工作室统一标准(game-studio-pipeline 07):**只开英国**,其他一律不开(包括未知):

| 国家 | 门槛 | 依据 |
|---|---|---|
| 英国 GB | 13 | Data Protection Act 2018 第 9 条:13;儿童适龄设计规范要求未成年默认不画像,CHILD 待遇满足。英国数字同意年龄 13,所以 UMP 请求不设 TFUA |

0.7.6–0.8.5 曾开:美国/英国 13 岁起、欧洲经济区/瑞士/加拿大/日本/韩国 16 岁起,青少年用 TEEN 待遇 + 素材 T(统筹 #26)。改动原因:美国部分州法对未满 18 有额外限制,工作室标准更保守。要多开某个国家,只改 `TEEN_MIN_AGE` 一行并在本表写上依据(单元测试会检查只有表内国家放行)。

## 4. 执行顺序(资格先于一切)

1. 启动:读国家 → 判资格。**不放行就到此为止**:不做 UMP、不初始化 SDK、不预加载插屏,所有激励入口隐藏(去广告的仍免看可领)。广告 SDK 在启动时一点都不跑:清单用 `tools:node="remove"` 去掉它自带的 `MobileAdsInitProvider`,也去掉 `ACCESS_ADSERVICES_AD_ID/ATTRIBUTION/TOPICS` 三个权限(0.8.5 起,工作室自查清单;`npm run mobile:check` 两个包都查)。
2. 放行:UMP 更新 → 需要时弹同意表单 → `canRequestAds` 才继续。同意流程可能要等一阵(表单、网络),期间资格变了(改了生日、换了国家)就不再初始化 SDK:初始化前、写完设置后各再查一次资格(0.9.3 起;之前等完同意就直接初始化一次)。
3. 初始化前 `configure`(青少年 G + CHILD,成人 T),AdMob 插件 `initialize` 时再带 `maxAdContentRating`(青少年 General、成人 Teen;0.8.6 起不再带 `tagForUnderAgeOfConsent`,不和新的年龄待遇混用),初始化后再 `configure` 一次(插件的 initialize 会整份覆盖设置)。之后**每次请求前**核对设置与当前资格一致,不一致先重设。
4. 资格变化(补答年龄、过生日、回前台国家变了):代数 +1;**之前加载好的插屏、加载中的激励视频一律丢弃不展示**;不再放行就回到第 1 步状态。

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

- 设置 →「广告同意诊断」:新增一行「年龄与国家」(状态 · 年龄档 · 国家 · 放行 teen/adult 或不请求 + 原因);「测试国家」本机 / US / GB / DE / IN / 未知(下次判定立即生效,不用重启);「清除年龄，重新询问」(清掉年龄记录并重启页面,马上再问)。日志里能看到 `ads blocked: …`、`ads.configure teen -> rating=T treatment=TEEN`、`ads eligibility: … -> …`、`interstitial: dropped, eligibility changed`。
- **正式包没有这些**:测试国家、清除年龄的代码在构建时去掉(`__AD_TESTING__`);`npm run mobile:check` 检查正式包里没有 `wood-blocks.age-test`。
- 逐档准备:清除年龄 → 选测试国家 → 按下面出生年月作答:
  - 未满 13:当年 −9 年;13–15:当年 −14 年;16–17:当年 −17 年(月份选 1 月);成人:1990 年。
  - 组合:US 13–15(放行 teen)、DE 13–15(不放行)、DE 16–17(放行 teen)、IN 16–17(不放行)、未知 16–17(不放行)、未知 成人(放行 adult)、任意 未满 13(不放行)、跳过(不放行)。
- 进度准备沿用 MOBILE_TEST(测试全解锁、付费商品预览、去广告);去广告 + 年龄未知:入口在且免看直接领,诊断日志里没有任何 ads.initialize。
