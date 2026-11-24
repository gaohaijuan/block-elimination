# 手机商店版(Google Play / App Store)

用户 2026-11-22 定:海外上架 Google Play 与 App Store,先 Google Play。主体:郑州腾达游戏科技有限公司(联系及客服邮箱 tengdagames@gmail.com)。海外名 **Block Spree**(商店标题 Block Spree: Block Puzzle)。

## 结构
- 同一份游戏代码,外面套 Capacitor 7(`capacitor.config.json`,安卓工程在 `android/`)。
- 网页 `dist/mobile/` 由 `npm run build` 生成:就是浏览器入口 `src/platform/browser.ts`,但编译时 `__STORE_BUILD__ = true`(`scripts/build.mjs`)。
- **正式包与测试隔离**(`src/services/testing.ts` 的 `STORE_BUILD`):App 从 `https://localhost` 加载,原来的“本机预览”判断会误开测试工具。商店版里:
  - 全关解锁、难度调试器、免费领道具/不扣金币一律关闭;
  - 地址参数(`?lang`、`?debug`、`?stamina=free`、`?ads=off`…)全部忽略;
  - 不画模拟的微信胶囊,用手机真实安全区(CSS `env(safe-area-inset-*)`)。
  - `tests/testing.test.ts` 检查开关逻辑和构建产物。
- **激励视频**:`src/services/admob.ts`,通过原生桥调用 `@capacitor-community/admob`。只有“看完得奖励、再关闭”才算完成,中途关闭算取消,加载失败算不可用;测试在 `tests/admob.test.ts`。
  - 调试包只用 Google 公开的**测试**广告:App ID `ca-app-pub-3940256099942544~3347511713`(`AndroidManifest.xml`),激励视频位 `ca-app-pub-3940256099942544/5224354917`。正式广告位等 AdMob 账号建好后再换,换之前不要发正式包。
- **隐私同意**:第一次请求广告前走 Google UMP(`createAdMobSession`),欧洲经济区/英国/瑞士弹同意表;拒绝也能玩,只是不请求广告(看视频入口提示暂不可用)。需要时设置里出现“隐私选项”。正式上线前要在 AdMob 后台“隐私和消息”里建好 GDPR 消息。
- **插屏**:规则见 SYSTEMS.md §6;测试位 `ca-app-pub-3940256099942544/1033173712`。
- **内购**:`@capgo/native-purchases` 7.19.3(Play 结算库 8.3)。商品表与规则见 SYSTEMS.md §5;Play 后台要按表建 8 个“一次性商品”(id 必须一字不差)。电脑预览用假结算(立即成功)。
- **数据统计**:`src/services/analytics.ts` 已埋点(level_start / level_end / endless_end / tutorial_complete / ad_rewarded / ad_interstitial / shop_open / purchase_granted)。要真正上报:建 Firebase 项目(公司账号)→ 下载 `google-services.json` 放进 `android/app/` → `npm i @capacitor-firebase/analytics@7.5.0 firebase` → `npx cap sync android`。没装之前什么都不发。
- **返回键**:`@capacitor/app` 的 backButton → `GameApp.back()`:先关弹窗/页面,游戏中打开暂停菜单,主页上才退出 App。
- **目标版本**:compileSdk / targetSdk 36(Google Play 2026-08-31 起的要求),需要 SDK platform 36。target 35 起强制全面屏:`capacitor.config.json` 的 `adjustMarginsForEdgeToEdge: "force"` 让网页避开状态栏和导航栏,栏位显示游戏蓝(`colors.xml` gameBackground)。
- 存档:WebView 的 localStorage(与网页版同一套 `wood-blocks.*.v1` 键),卸载 App 会清空。
- 排行榜:商店版暂不可用(显示未连接),和网页版一样。

## 包名
- 调试包:`dev.blockspree.debug`(独立标识,不占用正式包名)。
- 正式包名未定,等用户确认后在 `capacitor.config.json` 和 `android/app/build.gradle` 里改。

## 出调试包
需要 JDK 21 和 Android SDK(platform 36、build-tools 35/36)。本机装在 `/home/dev/toolchains/`。

```
npm run build                      # 生成 dist/mobile
npx cap sync android               # 把网页和插件同步进 android/
node scripts/mobile-icons.mjs      # 临时图标与启动图(定稿 Logo 放在蓝底上;商店正式图标另出图)
cd android && ./gradlew assembleDebug   # → android/app/build/outputs/apk/debug/app-debug.apk
```
`versionName` 跟 `package.json` 一致,`versionCode` = 主×10000 + 次×100 + 修订。

## 测试
真机测试清单:`docs/MOBILE_TEST.md`。

## Play 后台申报
权限核对、应用内容(广告、内容分级、目标受众、广告 ID)、数据安全表:`docs/PLAY_CONSOLE.md`;隐私政策英文草稿:`docs/privacy-policy.md`。
