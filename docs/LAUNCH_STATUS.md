# 上架进度(2026-11-28)

2026-11-28 起上架由本项目独立完成(不再经统筹)。本文是公开仓库里的进度表;签名机器、后台标签页等操作细节记在本机 `.local/RESUME.md`(不进仓库)。

## 已完成

| 项 | 状态 |
|---|---|
| 正式包配置 | `store-release.json`:包名、AdMob 应用与两个广告位、Play 游戏服务项目(0.7.7 起) |
| 最新候选 | 0.8.1(801):重装自动恢复云存档(0.8.0)、设置里云存档新图标;核包 27 项全过(`npm run mobile:check`) |
| 下一个更新(最新 1.1.3) | 1.1.3 装修小院界面壳(假数据,只在测试包设置/QA 诊断页能进,玩家看不到,docs/YARD.md §7);1.1.2 年龄题按工作室新规则改三档、教学前问、未满 18 岁儿童待遇广告、只对 18+ 统计(ADS_AGE.md;送审时(用户 11-30 认可):目标受众改勾 9–12/13–15/16–17/18+ 且“吸引儿童”选是,隐私政策年龄段和儿童一节、数据安全同版改,ADS_AGE.md 第 4 节);1.1.1 去掉插屏广告(用户 11-29;送审时把后台 no_ads 商品说明改掉“Removes interstitial ads”,隐私政策里的 interstitial 一句随该版上线同步改,见 PLAY_CONSOLE.md §5);1.1.0 过关烟花音效和振动有时不响(1.0.6 两次读时钟)已修;1.0.9 统计事件按工作室统一口径(level_name/success、tutorial_begin、reward_granted,MOBILE.md「数据统计」);1.0.8 下架 49.99/99.99 两档金币包(Play 后台两件购买选项已停用;送审时把审核说明里的商品改成 6 件,文字见 PLAY_CONSOLE.md §6);1.0.5 果园集市音效、1.0.6 过关动画;0.8.9–1.0.7 代码复查与六轮独立复测修复(写后复查只读、另一台钱包不同就询问、写后 15 秒复查云端、恢复旧档时补发备份后已付费订单、写盘成功才结算订单、炸弹推土机不写回旧钱包、云存档每次先读且只覆盖自己见过的那份、冲突保留另一台的副本交游戏比较且等 Play 确认解决才返回、有付费道具或订单记录不当新装、恢复时保留订单记录且没裁过账本的旧副本补发备份后的未结算单、未结算订单不被挤出账本、同意等待中资格撤销不初始化广告、Windows 换行)、0.8.8 任务金币 50→20(3 倍 60)、0.8.2 振动加长、0.8.3/0.8.4 首页按钮与资源牌对齐、0.8.5 启动时不跑广告 SDK(去 MobileAdsInitProvider 和 ADSERVICES 权限)、0.8.6 青少年广告只开英国(CHILD + G)、0.8.7 按钮居中 2px@1080 与对比度门禁;0.8.4 已签名,0.8.5 起待下次出包(一天一次)并红米验证后签名;801 过审后作为第一个更新送审 |
| 正式版 | **2026-11-29 已送审**:801 (0.8.1),176 个国家/地区 + 其他国家/地区(不含中国大陆),未开自管式发布(审核通过即上线);Play 游戏服务项目已发布 |
| 分龄广告(#26) | 0.7.6 起,见 `docs/ADS_AGE.md` |
| 云存档 | 0.7.4 起代码就绪,0.7.7 正式包带上 Play 游戏服务项目;2026-11-29 用户定:第一个更新照常开云存档(不暂缓、不改手动),双机并发提交的残余风险见 MOBILE.md |
| 商店文字 | `store/listing.json`,15 种语言,已测 Play 长度限制 |
| 商店截图 | `npm run store:shots`,每语种 5 张 1080×1920 |
| 图标 / 置顶大图 | `store/icon_512.png`、`store/feature_graphic.png`;**新图标已定稿(1.1.4,用户 11-30 选第 9 轮)**:store/icon/ 母版,store/icon_512.png 与安卓启动图标已换;送下次更新时 Play 商品详情图标一起换(docs/store/icon.md) |
| 商店标题 | 2026-11-30 定 `Block Spree: Puzzle Game`(中文 `Block Spree：方块消除`),store/listing.json 已改,下次送审时改 Play(docs/store/naming.md) |
| 隐私政策 | **已上线**:https://tengda-games-studio.pages.dev/games/block-spree/privacy/en/ 和 `/zh/`(0.7.9 版,含使用统计一节,2026-11-29 生效)。源文件 `store/privacy/privacy-{en,zh}.html` |
| 签名与内部测试 | 2026-11-29:709 与 801 用上传密钥签名(证书指纹与后台一致),已发布到 Play 内部测试轨道 |
| 真机验收 | 2026-11-29 红米(Android 13):分龄广告 7.1–7.4、7.6、7.7;Firebase 答前关、答后上传;隐私政策页;云存档同步与重装自动恢复(801) |
| 应用内容 | 2026-11-29:11 项声明全部提交(隐私政策、广告、广告 ID、目标受众 13+、内容分级 ESRB E / PEGI 3 / IARC 3+、数据安全按 `docs/PLAY_CONSOLE.md` 第 4 节等);默认商品详情已保存 |
| 数据统计 | 0.7.9 起 Firebase(项目 block-spree-660c6),和广告同一年龄规则;AdMob 已关联、开了展示层级收入;GA 数据保留 2 个月、Google 信号关。见 `docs/MOBILE.md`「数据统计」 |

## 隐私页怎么更新

公司网站是 Cloudflare Pages「直接上传」项目 tengda-games-studio,每次部署整站替换。方块的两页已加进网站源码(`game-legal/block-spree/` + build.mjs 里 5 行),甜蜜三连的会话从同一份源码部署时也会带上。改政策:改 `store/privacy/` 两页 → 拷进网站源码 `game-legal/block-spree/` → `node build.mjs`、`node verify.mjs`、`node verify-block-spree.mjs` → `python package-site.py` → 后台 Create deployment(Production)上传 zip → 用 curl 核对两页和其它游戏页面都在。**部署前先确认网站其它页面与线上一致**(别的游戏可能刚部署过新版本)。

## 下一步

1. 等 Google 审核(通常 7 天内),通过后自动上线。审核期间不改商品详情,免得排进新的待审更改。
2. 上线后:商品详情补其余 13 种语言(`store/listing.json` + `npm run store:shots`;Play 上英文/中文文案是在后台直接写的,补语种前先对齐);在 Firebase 里确认 ad_impression 带收入(AdMob 展示层级收入开关未能复核)。
3. 想要发布前测试报告的话,把同一个 AAB 发到封闭测试轨道(内部测试轨道不生成)。
