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
- 存档:WebView 的 localStorage(与网页版同一套 `wood-blocks.*.v1` 键),卸载 App 会清空。
- 排行榜:商店版暂不可用(显示未连接),和网页版一样。

## 包名
- 调试包:`dev.blockspree.debug`(独立标识,不占用正式包名)。
- 正式包名未定,等用户确认后在 `capacitor.config.json` 和 `android/app/build.gradle` 里改。

## 出调试包
需要 JDK 21 和 Android SDK(platform 35、build-tools 35)。本机装在 `/home/dev/toolchains/`。

```
npm run build                      # 生成 dist/mobile
npx cap sync android               # 把网页和插件同步进 android/
node scripts/mobile-icons.mjs      # 临时图标与启动图(定稿 Logo 放在蓝底上;商店正式图标另出图)
cd android && ./gradlew assembleDebug   # → android/app/build/outputs/apk/debug/app-debug.apk
```
`versionName` 跟 `package.json` 一致,`versionCode` = 主×10000 + 次×100 + 修订。

## 测试
真机测试清单:`docs/MOBILE_TEST.md`。
