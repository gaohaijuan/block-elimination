# 手机商店版(Google Play / App Store)

用户 2026-11-22 定:海外上架 Google Play 与 App Store,先 Google Play。主体:郑州腾达游戏科技有限公司(联系及客服邮箱 tengdagames@gmail.com)。海外名 **Block Spree**(商店标题 Block Spree: Puzzle Game,2026-11-30 起,见 docs/store/naming.md)。

## 结构
- 同一份游戏代码,外面套 Capacitor 7(`capacitor.config.json`,安卓工程在 `android/`)。
- 网页 `dist/mobile/` 由 `npm run build` 生成:就是浏览器入口 `src/platform/browser.ts`,但编译时 `__STORE_BUILD__ = true`(`scripts/build.mjs`)。
- **正式包与测试隔离**(`src/services/testing.ts` 的 `STORE_BUILD`):App 从 `https://localhost` 加载,原来的“本机预览”判断会误开测试工具。商店版里:
  - 全关解锁、难度调试器、免费领道具/不扣金币一律关闭;
  - 地址参数(`?lang`、`?debug`、`?stamina=free`、`?ads=off`…)全部忽略;
  - 不画模拟的微信胶囊,用手机真实安全区(CSS `env(safe-area-inset-*)`)。
  - `tests/testing.test.ts` 检查开关逻辑和构建产物。
- **激励视频**:`src/services/admob.ts`,通过原生桥调用 `@capacitor-community/admob`。只有“看完得奖励、再关闭”才算完成,中途关闭算取消,加载失败算不可用;测试在 `tests/admob.test.ts`。
  - **0.6.4 修复(红米 601:看完 +1 格广告不解锁)**:游戏不引入 `@capacitor/core`,用的是安卓生成的 `window.Capacitor.Plugins.AdMob`(JSExport),它的 `addListener` **直接返回 `{remove}`,不是 Promise**。旧代码 `addListener(...).then(...)` 在第一个监听后就抛错,只注册上“发奖励”,“关闭/展示失败”都没注册,请求立刻返回 error(日志:Reward 之后 Dismissed 报 "No listeners found")。插屏同样从没展示过。现在两种形态都 `await`,三个监听注册齐了才加载和展示;关闭时还没收到奖励就再等 0.4 秒接迟到的奖励;每次请求结束都移除自己的监听。+1 格解锁后立即存进进行中关卡(冷启仍开着)。
  - **1.3.6(Codex 复审 12-01 待确认项)**:三个监听是全局的,现在只认本次广告**展示之后**的事件,上一个广告迟到的奖励/关闭不会算到正在加载的下一个头上;关闭后等迟到奖励放宽到 1.5 秒(实测有 700 毫秒才到的);收到奖励但一直没收到关闭,30 秒后按看完结算,监听移除,不会一直「忙」。
  - 回归:`tests/admob.test.ts`的仿插件(1.1.1 起没有插屏测试)改成安卓的同步 `{remove}` 形态(旧代码会失败),外加 Promise 形态;`npm run test:rewarded` 用真实网关 + 仿原生插件 + 真实点击跑 +1 格(看完解锁、冷启保留、只发一次;提前关闭/展示失败不发)、任务 3 倍、签到双倍、商城免费金币。
  - 调试包只用 Google 公开的**测试**广告:App ID `ca-app-pub-3940256099942544~3347511713`,激励视频位 `ca-app-pub-3940256099942544/5224354917`。正式 ID 填在 `store-release.json`,只进正式包(见下面「正式包」)。
- **隐私同意(0.5.1 起)**:Google UMP 3.2.0(`play-services-ads` 24.7.0 解析到的版本),经应用自带的原生插件 `AdConsentPlugin.java`(`window.Capacitor.Plugins.AdConsent`)调用;AdMob 插件自带的同意接口在更新失败时拿不到 SDK 存的资格,所以不用。门控在 `createAdMobSession`(`src/services/admob.ts`),测试在 `tests/admob.test.ts`:
  - 每次启动先更新同意信息(不挡游戏,离线也能直接玩教学);更新成功后调 `loadAndShowConsentFormIfRequired`,只在 UMP 认为需要时弹表。
  - 只有 `canRequestAds` 为真才初始化广告 SDK、加载激励视频(1.1.1 起没有插屏)。更新或表单失败时只用 SDK 自己存的资格(`canRequestAds()`);状态未知或不允许就**零广告请求**,看视频提示“视频暂不可用”,下一次看视频时再试更新。
  - 更新成功但不允许(拒绝)时隐藏看视频入口,直到“隐私选项”改了选择;隐私选项入口按 `privacyOptionsRequirementStatus` 出现在设置里,改完立刻按新状态放行或拦截。
  - 隐私政策:0.7.8 起设置页有「隐私政策」一行,打开 `store-release.json` 的 `privacyPolicyUrl`。1.1.8 起是公司官网 https://www.tengdagames.com/games/block-spree/privacy/en/(用户 2026-11-30 定:游戏内隐私、协议链接一律跳官网,路径不变只换域名);0.7.8–1.1.7 是旧站 tengda-games-studio.pages.dev(旧站保留,在审的 801 仍指向它)。1.1.8 起按游戏语言选页:中文(zh-Hans/zh-Hant)打开 /privacy/zh/,其余语言 /en/(`src/config/policy-page.ts`;游戏语言默认跟随系统语言,玩家在设置里改了就按改后的)。核包查正式包和测试包里两个新地址都在、没有 pages.dev。游戏里没有用户协议入口;UMP 同意表单里的隐私链接在 AdMob 后台「隐私权和消息」里配,不在包里。
  - **测试包诊断**(只在调试包,Google 测试广告位):设置 →“广告同意诊断”。显示 UMP 状态、canRequestAds、隐私选项需要与否、上次结果和错误码,以及同意和广告请求的先后记录(不含任何 ID,也写到 logcat `[ads]`)。可选测试地区(真实网络 / EEA / 其他地区 / 美国受管州,UMP debugGeography)、模拟更新失败或表单失败,以及重置同意后重查。地区覆盖和重置只在可调试的包里生效,正式包的原生插件忽略它们,JS 也不传。
- **插屏**:1.1.1 起不做(用户 2026-11-29,SYSTEMS.md §6);`store-release.json` 不再有插屏广告位。
- **内购**:`@capgo/native-purchases` 7.19.3(Play 结算库 8.3)。商品表与规则见 SYSTEMS.md §5;Play 后台按表建一次性商品(id 必须一字不差;1.0.8 起在售 6 个,49.99/99.99 两档已停用)。电脑预览用假结算(立即成功)。**0.5.5 起所有结算调用排队、一次一个**(`src/services/billing.ts`):插件只有一个共用的 BillingClient,每次调用都会新开一个、关掉正在用的,用完再关掉共用的那个;查价格和查已购同时发出就会互相断连。503 红米冷启和进“金币礼包”时,八项都“暂不可用”,原因就是查商品收到 -1“Service connection is disconnected”。现在规则是:
  - 查询失败,原样再问一次;
  - 购买不重试;
  - 单次查询最多等 30 秒,购买最多等 5 分钟,超时就放行后面的调用。

  回归测试:`tests/billing-concurrency.test.ts` 和 `npm run test:store` 第 8 段。两者都用一个仿插件模拟这个共用连接;换回旧代码时,两处都会复现“同时发出、双双断连”。

  **0.5.6 起,没到账的购买由游戏自己再查**。505 红米:600 金币许可测试单已付款,从 Play 的“购买验证”设置返回后,插件报 USER_CANCELED,余额停在 90;直到手动“恢复购买”才到账。原因有两层:
  - Play 结账页是盖在游戏上的半透明界面,网页始终可见,不会触发 visibilitychange,所以 `resume()` 不运行、不查已购;
  - 插件收到取消后就关掉连接,之后 Play 再记下的订单只能靠查已购找回。

  现在的做法:
  - 只要购买没到账(取消、待付款、出错),之后约 2½ 分钟内再查已购 7 次(0/2/5/10/20/40/80 秒,`PURCHASE_CHECKS_MS`);
  - 安卓 Activity 回到前台(`@capacitor/app` 的 resume)也查一次;查的过程中又有新的查询请求,查完再补查一次;
  - 回到游戏 4 秒后购买仍没回音(回调丢失),就放弃等这次购买,让后面的查询照常进行,订单由查已购找回,不再把商城卡住 5 分钟;
  - 发放仍按订单令牌去重,取消(查不到订单)和待付款(状态 2)都不发;发放存档后才 consume/acknowledge,失败的下次查询再补。

  回归测试:`tests/billing-concurrency.test.ts` 和 `npm run test:store` 第 9 段。第 9 段覆盖五种情况:已付款但报取消(订单 1.5 秒后才列出)、回调丢失、真取消、待付款后批准、正常购买,外加重复回前台、两次恢复、切后台。去掉这次的改动,第 9 段会在等 +600 时超时。
- **数据统计**(0.7.9 起):Firebase 项目 `block-spree-660c6`(独立于 Play 游戏服务的 Cloud 项目,删 Firebase 不会连带删云存档登录),登记了正式包 `com.tengdagames.blockspree` 和测试包 `dev.blockspree.debug` 两个应用;插件 `@capacitor-firebase/analytics` 7.5.0,统计库 23.2.0(`variables.gradle`)。
  - 埋点(`src/services/analytics.ts`;1.2.0 起照工作室 08 §5 改名):level_start / level_end / tutorial_begin / tutorial_complete / rewarded_ad_complete、rewarded_ad_skipped、ad_load_fail(format=rewarded、reason=unavailable/error;busy 不记)/ reward_granted(source = ad / ad_skip / test)/ shop_open(source = home / game / yard)/ purchase_granted、purchase_revoked(product_id)/ post_score(无尽:score、level=endless、lines)/ spend_virtual_currency(小院买物件:virtual_currency_name=coins、value、item_name=物件)/ select_content(content_type=yard、item_id=点过的款式);不带个人信息,不设用户 ID。旧名(1.1.x):ad_rewarded(result)、reward_granted 的 via(video/no_ads)、purchase_granted 的 product、endless_end。
  - **崩溃上报(1.2.0 起,`src/services/crash.ts`,工作室 08)**:@capacitor-firebase/crashlytics 7.5.0 + firebase-crashlytics 20.0.5(BoM 34.12 与 analytics 23.2.0 同代)+ Gradle 插件 firebase-crashlytics-gradle 3.0.6(和 google-services 一起套用,它写入的 build id 缺了 Crashlytics 会在启动时停掉应用,核包查)。清单 `firebase_crashlytics_collection_enabled=false`;和统计同开同关(analyticsPlan 不是 off 才开);没答年龄、地区或 EEA 同意未定时报告留在手机上等,答了未满 18 或关了「数据统计」就删掉待发报告;页面脚本错误按非致命上报,同一错误一次启动只报一次、最多 20 个。QA 包诊断页有「测试崩溃」(正式包没有,核包查)。首次验证:QA 包 18+ 点测试崩溃→重开→5 分钟内 Firebase 控制台出现。申报:数据安全加「应用信息和性能 → 崩溃日志、诊断」和「设备或其他 ID → Crashlytics 安装 UUID」(收集、不共享、应用功能/分析);隐私稿 `store/privacy/next/`(1.4.2 稿:加 Crashlytics 一节、小院花费和退款收回)。
  - **退款收回去广告(1.2.0 起,`purchases.ts` checkNoAds)**:Play 账号的已购列表(只认 Play 结账,预览和付费商品预览期间不算)两次成功查询、相隔至少 1 小时都没有去广告订单(已购或待付款都算有)才关掉 noAds;中间又出现就清零;已发的金币道具不收;记 purchase_revoked。再买会再发。
  - **工作室统一口径(2026-11-29,1.0.9 起)**:level_start、level_end 带 `level_name`(`level_<关号>`)和 `success`(过关 1、失败 0,Firebase 的 SUCCESS 是整数),原有 level/result/score/stars 照留;有教学就记 tutorial_begin / tutorial_complete;激励广告分两条:视频结果(1.2.0 起 rewarded_ad_complete / rewarded_ad_skipped / ad_load_fail,1.1.x 是 `ad_rewarded`)和 `reward_granted`(奖励真正发到存档后才记,`placement` 同上,1.2.0 起 `source` = ad / ad_skip,1.1.x 是 `via` = video / no_ads,买了去广告不看视频直接领也记);广告展示只靠 AdMob SDK 的 ad_impression,ad_interstitial 是自定义名,不重复。
  - **教学事件(1.1.2 起)**:新装先问年龄(三档,盖在教学棋盘上),答完才开始教学,这时记 tutorial_begin;18 岁及以上教学开始和完成都收得到,未满 18 岁不收(统计冒烟第 6 段)。1.0.9–1.1.1 年龄题在教学之后,新装用户的教学事件全被丢。
  - **谁被统计**(1.1.6 起,工作室规则 08 第 2 节,`src/services/analytics.ts` 的 `analyticsPlan`):只有答了 18 岁及以上、且设置里「数据统计」开着的玩家;没答、12 岁及以下、13–17 岁都不收集,事件直接丢弃不排队。地区按 UMP 写的 TCF 键(`AdConsentPlugin` 读 `IABTCF_gdprApplies` 和 `IABTCF_PurposeConsents` 第 1 位,只读这两个值,不碰同意串):
    - 欧洲经济区/英国/瑞士以外:游戏自己把 analytics_storage 设为同意,再打开收集;
    - 欧洲经济区/英国/瑞士:跟随 UMP。玩家拒绝“存储和访问设备信息”(TCF 第 1 项)就不开;同意了才打开收集,而且代码不自己授予 analytics_storage,由 AdMob 同意模式写进 Firebase(AdMob 账号已开同意模式);
    - UMP 还没回过话、也没存过结果:不开。**判定欧洲以外要有明确依据**:`IABTCF_gdprApplies=0`,或 UMP 更新成功且状态 `NOT_REQUIRED`(欧洲以外它不写这个键);要求弹表单(`REQUIRED`)或其它状态而键还没写入,一律算未知、不开,等表单答完(1.2.6 起,Codex 复审 12-01 第 7 条:之前更新成功就当欧洲以外,表单拒绝前统计已开)。
  - Firebase 随应用启动(初始化 provider),早于 UMP。清单默认关收集、关 ADID,四项同意(analytics_storage、广告存储、广告用户数据、广告个性化)默认拒绝;开启前再把三项广告同意设为拒绝,统计永不用于广告。
  - **设置「数据统计」**(只对 18 岁及以上显示,默认开,存 `wood-blocks.analytics.v1`):关掉 = 关收集;在欧洲以外再撤回 analytics_storage。欧洲只关收集,同意本身留给 UMP 的「隐私选项」。统计冒烟第 7、8 段;单测 tests/analytics.test.ts。
  - 测试包「广告同意诊断」页的年龄行会显示统计状态(开/开(按同意)/关、地区、设置是否关),UMP 日志带 gdpr= 和 storage=。
  - **`google-services.json` 不进公开仓库**(`android/.gitignore`):放在 `android/app/`,备份在本机 `.local/`,丢了从 Firebase 控制台 › 项目设置 › 你的应用重新下载(含两个应用)。正式包缺它或里面没有正式包名会被 `checkStoreRelease` 拦下。
  - 测试:`tests/analytics.test.ts`、`npm run test:analytics`(真实年龄屏+年龄判定+替身插件);核包检查两个包各带自己包名的 Firebase 应用。
- **返回键**:`@capacitor/app` 的 backButton → `GameApp.back()`:先关弹窗/页面,游戏中打开暂停菜单,主页上才退出 App。
- **目标版本**:compileSdk / targetSdk 36(Google Play 2026-08-31 起的要求),需要 SDK platform 36。target 35 起强制全面屏:`capacitor.config.json` 的 `adjustMarginsForEdgeToEdge: "force"` 让网页避开状态栏和导航栏,栏位显示页面杏色(`colors.xml` gameBackground #EBC5AF,0.5.0 起)。
- **图标与启动图**(0.5.0 起):用户 2026-11-25 定 I07_3(赤陶纯色底、3×3 黏土方块、中间一横一竖五块十字炸开)。`store/icon_512.png` 是 Play 的 512 高清图标,`store/feature_graphic.png` 是 1024×500 置顶大图(L2 Logo)。`npm run mobile:icons` 由 icon_512 生成桌面图标:旧版满版、圆形版缩到 86% 再裁圆、自适应图标前景缩到 60%(圆形和圆角方形遮罩下四角方块都完整),底色 #D98060;启动图是 L2 Logo 放在杏色上。
- **粗体字**:0.7.1 起,中日韩文字改用游戏自带的真粗体字体(I18N.md「粗体字体」);下面讲的检测加描边只作其它文字的后备。(0.6.7 原记录)2026-11-26 红米上,字重 800 的中文画成常规体,数字和英文却是粗体,各页面都显得发虚。原因是那台手机的中文字体没有粗体字形,WebView 也没有替它合成。
  - 检测:游戏为每套字体各检查一次,把样字按 400 和 800 两种字重画出来比较着墨量;粗体不比常规多出墨,就判定该文字缺粗体。拉丁字母和其他文字(中日韩、泰、俄)分开判断。
  - 补粗:缺粗体的那段文字再描一道同色细边,线宽为字号的 5.5%,不带阴影。这是同色加粗,不是黑描边。
  - 有真粗体的设备(电脑、带粗体的手机)不受影响。
  - 回归测试:`npm run test:layout` 用替身字体模拟所有字重都画成常规体,验证补粗生效、红米那种情况下数字不会被描边、字体有粗体时完全不描边。
- 存档:WebView 的 localStorage(与网页版同一套 `wood-blocks.*.v1` 键),卸载 App 会清空。
- 排行榜:商店版暂不可用(显示未连接),和网页版一样。

## 云存档(0.7.4 起)
用户 2026-11-27:卸载重装后数据全丢。现在进度存进玩家自己 Google 账号下的 Google Play 游戏「已存游戏」(Saved Games),卸载重装或换手机都能找回。我们不搭服务器,也不额外收集玩家数据。
- **存什么**:6 份进度存档(最高分、教学标记、闯关、金币道具与购买记录、签到任务体力、进行中的关),和付费商品预览另存的是同一组(`src/services/cloud-save.ts` 的 `PROGRESS_SAVE_KEYS`)。声音、语言这类设置不存。
- **进度值**:通关数优先,其次是星数,再次是最高分,最后是进行中关卡已走的步数,合成一个数(`progressOf`;步数 1.2.7 起)。在玩的棋盘也算存档内容:没通关、钱包是初始值但已在第一关放过块,不算新装,会上传;同样通关数下云端有别的手机的在玩棋盘(另一局 runId,或本机没有),上传会丢掉它,就弹框让玩家选(`runConflict`,Codex 复审 12-01 第 8 条:之前没在玩的 A 直接覆盖了 B 第二关的棋盘)。两台手机各自上传造成冲突时,不按进度自动选,规则见下面「上传时机」(0.9.7 起;之前用 `RESOLUTION_POLICY_HIGHEST_PROGRESS`)。
- **启动时对比本机和云端**(`decide`):
  - 本机是新装、什么都没有,云端有进度:直接恢复(写回存档后重新载入),提示「已从云存档恢复进度」。「什么都没有」= 没通关、没星、没最高分、0 金币、道具不多于新装、没有任何订单记录(Play 交回的去广告那一笔除外)、没买超值礼包(0.9.8 起加了道具和订单两条;之前买 600 金币全花成提示的本机会被当成新装直接覆盖);
  - 云端进度更多:主页弹出询问,盖在签到等自动弹出的页面上面;选「恢复云存档」就换成云端的,选「保留本机进度」就用本机的覆盖云端;
  - 恢复(不管自动恢复还是选了「恢复云存档」)时,本机的订单记录并进来,金币道具等其余用云端的;去广告和超值礼包任一边有就算有(0.9.9 起;之前恢复一份 0.9.4 时期的旧备份,它丢了一笔仍未消费订单的记录,Play 再报这笔时会再发 600)。本机已结算的订单一律留记录(Play 不会再报,留着无害);本机仍未结算、云端副本又没有的订单:看副本**可能不可能丢过**它——有 `ledger: 2` 标记(0.9.9 起写的,从不丢未结算单),或账本里的订单(含未结算)不到 100 条(从没裁过;旧版满 100 条才裁,裁完不会再变少;1.0.2 起连未结算的一起数,1.0.0/1.0.1 只数已结算,裁过后又有一笔重新转为未结算的 99+1 旧账本会被误认成没裁过),就说明副本里从来没有这笔,金币也不在副本钱包里(发放时金币和记录一起存),于是不留记录,Play 再报时发到恢复后的钱包里;只有不带标记且账本满 100 条的旧副本可能裁掉过它(金币可能在里面),才留记录不再发(1.0.0 起;0.9.9 对所有不带标记的旧副本都留记录,恢复一份买单前的 0.8.1 备份会吞掉那笔 600)。副本从来没有过的订单(判断同上;已结算的只看账本满没满 100 条),只要本机记了它买的商品(1.0.3 起每笔都记),就在恢复后的钱包上原样再发一次并带上记录(未结算的仍是未结算,Play 再报不再发):回到旧存档不撤销玩家花的真钱,撤销的是这期间用它买的东西(道具用副本的)。没记商品的(1.0.3 以前发的):未结算的交给 Play 再报时补发;已结算的只留记录,金币随被替换的本机钱包没了(没法知道是哪个商品,也不凭余额猜)。询问框里「云存档」的金币显示恢复后实际会有的数(含补发)。
  - 云端钱包会丢(0.9.1 起,`walletConflict`):云端有本机没记过的购买订单;或者云端是别的手机写的(每份云存档带写它的安装编号 `dev`,0.9.0 以前的没有,也算别的手机),金币或任一道具和本机**不一样**(1.0.7 起;之前只看比本机多,另一台合法花掉的金币会被本机较多的余额悄悄盖回去)。这时即使本机进度相同或更多,也弹询问框,写明两边各通关几关、各多少金币,由玩家选;本机自己早先写的那份怎么不同都不算(那是这台手机自己的历史);
  - 本机进度相同或更多,内容不同,且不属于上面的情况:上传。
- **上传时机**:存档有实际变化后 20 秒上传一次,连续多次变化只传一次;切到后台时立即上传。
  - 读写排队一次一个,每次写入用开始写那一刻的存档,旧的写入不会后完成盖掉新的(0.9.1 起);
  - 每次同步都先读云端:云端还是这台手机上次读到或写入的那份,才写;不是(别的手机写过、上次写失败或遇到冲突、上次没读到)就重新比较(恢复/询问/上传)再说(0.9.5 起;0.9.1 只在启动时比较一次,两台都比较过之后,后同步的一台仍会盖掉另一台新到的金币和订单);
  - 每次写成功后 15 秒再读一次云端(`CONFIRM_MS`,1.0.4 起):还是自己写的那份就什么都不做;不是(另一台几乎同时也提交了,云端只留了它的)就重新比较,该问就问,不用等这台下次存档。复查**只读**:比较结果是上传或恢复时什么都不做,留给下一次普通同步;复查也不会再安排复查(1.0.7 起;1.0.4–1.0.6 复查走到上传分支会再写一次,读到旧缓存时每 15 秒写一次);
  - 原生写入带上「上次看到的那份」(`expected`),快照里已经不是那份就拒绝写(`changed`),下次同步重新比较(0.9.5 起);
  - 恢复后不再反复询问(1.2.8 起,Codex 复审 12-01 第 9 条):恢复时记下这次用的云端那份原文(本机 `wood-blocks.cloud-restored-from`),重载后第一次同步若云端还是那份,就把恢复结果(含按 `withLedger` 补回的本机实付订单)按 `expected` 条件写上去,不再弹框;云端已被别的手机更新,就按新差异比较、询问。第一次读到云端后清掉这个记录。
  - 冲突不再交给 Play 按进度自动选(0.9.7 起改 `RESOLUTION_POLICY_MANUAL`)。1.2.2 起原生层不自己选:读到两份时原样交回两份(`data`/`other`/`conflictId`,冲突先不解决),由游戏 `settleConflict` 定留哪份——有一份是本机写的就留另一台的(本机那份本来就在本机存档里);两份都不是本机的(第三台手机,或重装后安装名变了)就留进度高的(同进度留新的),并把另一份独有的已付款订单按 `withLedger` 补发到留下那份上,然后调 `resolve` 让 Play 落定,落定成功才拿它和本机比较,钱包有差异就弹框显示两边(Codex 复审 12-01 第 3 条:之前原生按进度留 A,B 的 600 币已消费订单被丢,第三台恢复成 50 币零订单)。落定失败、冲突已不是那一个(`stale`)或期间又来一份冲突,都报读取失败,什么都不写,下次同步重读;写入时遇到冲突只报 `conflict`,留给下次读取处理;
  - 仍然存在的边界(应用层关不掉):Snapshots API 没有「条件提交」,两台手机从同一份打开、都通过比对后都能提交。后提交的那份留在云端,先提交那台的钱包仍在它自己的存档里,它下次同步读到不是自己见过的那份,就重新比较并弹框,不会悄悄丢;真实 Play 后端对这种并发提交记冲突还是直接覆盖,需两台真机联调确认。唯一会真丢的情况:两台几乎同时同步(各自读完到提交之间,约一两秒),被盖掉的那台在写后 15 秒的复查读之前就被卸载或清了数据(1.0.4 以前要等它下次同步:打开游戏、存档变化 20 秒后、切后台),或者复查读时 Play 本地缓存还没拿到另一台的提交(真机待测)(单测「two phones commit over the same copy at once」按最坏情况模拟:两次提交都报成功、云端只留后一份);
  - 云端进度比本机多时绝不自动覆盖云端,除非玩家选了「保留本机进度」;
  - 询问框没回答之前不上传;
  - 付费商品预览期间是临时存档,一律不上传。
- **设置页「云存档」行**:未登录时显示「未登录」,点了弹出 Play 游戏的登录界面;已登录时显示「已同步 时:分」,点了立即同步。这台设备或这个包用不了 Play 游戏时,这一行不显示。
- **实现**:
  - 原生插件 `android/app/src/main/java/dev/blockspree/debug/CloudSavePlugin.java`,依赖 `play-services-games-v2:22.1.0`。它要求 minSdk 24,所以 0.7.4 起调试包也从 23 升到 24(正式包本来就是 24)。
  - 只有一份存档,名为 `block-spree-progress`。
  - 网页这边 `browser.ts` 负责读写存档、写入时通知同步、切后台时上传、恢复后重新载入。
- **启用条件**:`store-release.json` 填上 `playGamesProjectId`(Play 后台 Play 游戏服务的项目 ID,纯数字),只写进正式包的 `game_services_project_id`。调试包这一项为空,插件不启用。调试包的包名与 Play 游戏项目不符,本来也登录不了,所以云存档只能用 Play 内测轨道的包测。后台设置见 PLAY_CONSOLE.md 第 7 节。
- **修了一处循环**:体力满时,主页每次重画都会把体力计时写回存档。有了云存档,这会变成「上传 → 重画 → 写存档 → 再上传」的循环。现在体力满时不再改计时(`regenStamina`),并且内容没变化的存档不写、不通知上传(`putSave`)。
- **回归测试**:
  - `npm run test:cloud`(`scripts/cloud-smoke.mjs`):用模拟插件跑新装恢复、上传和防抖、切后台上传、询问后保留或恢复、设置页登录和同步、预览期间不上传、不可用时不显示;
  - `tests/cloud-save.test.ts`:覆盖决策规则和同步循环;
  - 文字检查 `npm run test:text` 也包含云存档行和询问框。

## 包名
- 调试包:`dev.blockspree.debug`(独立标识,不占用正式包名)。
- 正式包名填在 `store-release.json` 的 `packageName`,只在正式包里生效(Gradle 改 applicationId);调试包始终是 `dev.blockspree.debug`。

## 正式包(0.4.4 起)
公司给的正式信息只填一个文件 `store-release.json`(仓库根目录,不是密钥,可以提交):
```
{ "packageName": "com.xxx.blockspree", "admobAppId": "ca-app-pub-<16位>~<10位>",
  "rewardedUnitId": "ca-app-pub-<16位>/<10位>",
  "privacyPolicyUrl": "https://…" }
```
AdMob 用公司现有账号,方块消除单独建 Android 应用和两个广告位(激励视频、插屏);1.1.1 起只用激励视频。
`privacyPolicyUrl` 可先不填:填了(须 https 公开网址,格式不对 `build:release` 报错)调试包和正式包的设置页就多一行「隐私政策」,点开交给手机浏览器(Capacitor 把应用外的网址转给系统),游戏本身不跳走;网页版和微信版不显示。

| | 调试包 `npm run mobile:apk` | 正式包 `npm run mobile:release` |
|---|---|---|
| 网页构建 | `npm run build`:Google 测试广告位,测试模式 | `npm run build:release`:`store-release.json` 的广告位,非测试模式 |
| 包名 | dev.blockspree.debug | `packageName` |
| AdMob App ID(清单) | Google 测试 App ID | `admobAppId` |
| 拦截 | 网页里没有 Google 测试 ID 就**不让打**(防止调试包放正式广告) | 文件没填全、格式不对、仍是 Google 测试 ID、三个 ID 不属于同一账号、两个广告位相同、调试包名,`build:release` 直接报错;Gradle `checkStoreRelease` 再查一遍,网页里还有测试 ID 或没有这两个正式广告位就**不让打** |

- 检查规则在 `src/config/store-release.ts`(`releaseProblems`),测试 `tests/store-release.test.ts`;Gradle 端在 `android/app/build.gradle`。
- **交付前核包**:`npm run mobile:check -- <调试 APK> <未签名 AAB>`,直接从包文件核对,只打印是/否和个数,不打印任何 ID。
  - AAB:未签名;页面代码和清单里没有 Google 测试广告 ID(AdMob 插件自带的测试广告位常量在 dex 里,只有测试请求才用,不算);没有预览钩子;全部在售商品;版本号;
  - APK:包名、版本号;页面代码和清单只有 Google 测试 ID;
  - 两个包都把自带的网页在 Chrome 里用中文和英文各启动一次,读屏文字要说出真实关数,并且不能提测试入口。
  - 0.6.6 起才有这项检查。605 的 AAB 页面里还写着「闯关模式共30关…测试入口可全部选关」;现在 index.html 只留一句中文兜底,游戏启动后按玩家语言重写读屏文字,关数取 `LEVELS.length`。
- 打过正式包后想回到调试包:`npm run build && npx cap sync android`,否则调试包会被拦。
- 正式包还要签名(上传密钥),等包名定了再做;没签名时 `bundleRelease` 只出未签名的包。
- 2026-11-25 正式值已填(主人批准):包名 com.tengdagames.blockspree;AdMob 公司账号 Block Spree / Android 应用 ~5463817222,激励 /1264717768,插屏 /3005174846。Play Console 应用 ID 4972313550528518755(草稿“Block Spree: Block Puzzle”)。AdMob 应用未关联 Play 前投放受限。
- 正式包 minSdk 24(Google Play 自动保护要求上传包 ≥ 24,0.4.4 的 404 因 23 被拒);调试包仍是 23。是否放弃 Android 6 以后再定。
- 2026-11-25 09:52 0.4.5(405)由统筹签名,发布到 Play 内部测试(含 BILLING)。对应提交 7f5e5af,未签名 AAB SHA256 27f206ce…,从该提交清理重建逐字节一致。真机结果按 MOBILE_TEST.md 第 0 节回填,没测的不算通过。
- 2026-11-25 用假 ID 验过四种情况:空配置拦截正式包;填好后正式包包名、App ID、网页广告位都换成正式值且不含测试 ID;正式网页打调试包被拦;调试网页打正式包被拦。

## 出调试包
需要 JDK 21 和 Android SDK(platform 36、build-tools 35/36)。本机装在 `/home/dev/toolchains/`。

```
npm run build                      # 生成 dist/mobile
npx cap sync android               # 把网页和插件同步进 android/
node scripts/mobile-icons.mjs      # 临时图标与启动图(定稿 Logo 放在蓝底上;商店正式图标另出图)
cd android && ./gradlew assembleDebug   # → android/app/build/outputs/apk/debug/app-debug.apk
```
`versionName` 跟 `package.json` 一致,`versionCode` = 主×10000 + 次×100 + 修订。

## win-orca 重活排队(buildlock,大总管 2026-11-30)
- win-orca 上的重活(网页构建打包、Capacitor/Gradle、签名、安卓模拟器测试)同一时间只许一个项目做。开始前 `powershell -NoProfile -ExecutionPolicy Bypass -File C:\work\_tools\buildlock.ps1 acquire block-spree`(有人用会每 30 秒等一次),做完不论成败马上 `... release block-spree`,查看 `... status`;锁超过 2 小时算失效,一次重活别超过 2 小时。进程设 BelowNormal,在 Windows 上跑 Gradle 要加 `--max-workers=4`。
- 方块消除的网页构建、Gradle、单测冒烟都在 252(Linux)上跑,不占 win-orca,不用排队。**在 win-orca 上的只有签名**:`scripts/windows/sign-release.ps1 -Version <x.y.z> -Code <versionCode> -Expect <未签名 AAB SHA-256 前 16 位>`,脚本里 acquire/release 用 try/finally 包住、BelowNormal。
- 只读查看、改代码、252 上的测试不用排队。
- 252 里的重活限量(nice 19、并行 4、夜里跑)和 win-orca 签名排队:**2026-11-30 夜主人解除**(251 已关,资源够用),按正常速度跑;签名脚本里的锁保留无妨。照旧:不在主人桌面弹窗口;用完的浏览器、模拟器、后台进程关掉;真玩在红米上抽样。

## 252 内存:重活一次只跑一个(大总管 2026-12-01,基准 01)
- 252 曾因内存打满(WSL 32GB 上限)让主人电脑整机瘫痪。整个 252 同一时间只跑 1 个重活:game-tuner 体检、无头浏览器批量截图/冒烟、网页构建打包、大批量图片处理;单测和小改动不算。
- 开跑前看可用内存 `awk '/MemAvailable/{print $2/1048576}' /proc/meminfo`,低于 8GB 就等别人跑完。
- 跑完立刻关浏览器、dev server、子进程,不留常驻。卡了先看 /home/dev/memlog/。
- 默认并发:tuner `--parallel` 不超过 4(tools/tuner.json `parallel: 4`,别再传 16);出关/体检脚本(author-campaign --redo、audit-campaign、author-variants)最多 4 个子进程(环境变量 HEAVY_PARALLEL 可调小);Playwright 冒烟一律单浏览器单页面顺序跑(workers=1)。

## Windows 路径(大总管 2026-12-01:E 盘清空,项目只放 C 盘)
- 上传密钥:`C:\Vault\TengdaGames-PlayUpload\com.tengdagames.blockspree`(E:\Vault 的整份副本;密码文件 passphrase.dpapi 照用)。`scripts/windows/sign-release.ps1` 已改用它。
- 安卓 SDK:`C:\Android\sdk`(红米用 `C:\Android\sdk\platform-tools\adb.exe`)。方块消除的 Gradle 构建在 252 上跑(`android/local.properties` 的 sdk.dir 指 252 本机 /home/dev/toolchains/android-sdk),不用 Windows 的 SDK。
- 签名用的 JDK 在 `C:\work\android\jdk\jdk-17.0.21+9`;构建锁 `C:\work\_tools\buildlock.ps1`(C:\work 现在链到 E:\work,搬完改成真文件夹,路径不变)。

## 桌面试玩快捷方式(Windows)
- 只有玩家看得见的改动(内容版、界面改动)出包时才更新桌面试玩;只放文件、不开窗口(大总管 2026-11-30)。
- 快捷方式「方块消除 <版本>」是 Edge 应用模式打开 `C:\work\block-builds\<版本>\index.html`;**图标一律用 A**(1.4.5 起,主人 12-02;S2 备份 blockspree_s2.ico、X1 备份 blockspree_x1.ico、M1 备份 blockspree_m1.ico):`C:\work\block-builds\blockspree.ico`(由 store/icon/icon_1024.png 生成,PNG 条目的 ICO,16/24/32/48/64/128/256)。
- 换版本用 `scripts/windows/desktop-shortcut.ps1 -Old <旧> -New <新>`:改参数、设图标、改名、`ie4uinit -show` 刷新,核对其它快捷方式没动。
- 12-02 起快捷方式改由窗口启动器打开:`wscript C:\work\game-preview-window\block-preview.vbs` → 公用脚本 `game-window.ps1`(按屏幕缩放算尺寸、居中)。版本号写在 .vbs 的网址里,desktop-shortcut.ps1 会一起改。**窗口尺寸全工作室统一 340×736 逻辑像素**(约屏幕高 70%,主人 4K/200% 上实测 680×1472 物理像素;12-03 主人要求统一，取代原来忽大忽小的 430×932 / 强制缩放 1):.vbs 不传 -Width/-Height,不加 --force-device-scale-factor;测试脚本开 Edge 应用窗口同样用 --window-size=340,736。
- 没有 Windows exe;以后若出 exe,内嵌图标也用这个 ico。

## 测试
真机测试清单:`docs/MOBILE_TEST.md`。

## Play 后台申报
权限核对、应用内容(广告、内容分级、目标受众、广告 ID)、数据安全表:`docs/PLAY_CONSOLE.md`;隐私政策英文草稿:`docs/privacy-policy.md`。
