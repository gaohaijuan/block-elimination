# 上架进度(2026-11-28)

2026-11-28 起上架由本项目独立完成(不再经统筹)。本文是公开仓库里的进度表;签名机器、后台标签页等操作细节记在本机 `.local/RESUME.md`(不进仓库)。

## 已完成

| 项 | 状态 |
|---|---|
| 正式包配置 | `store-release.json`:包名、AdMob 应用与两个广告位、Play 游戏服务项目(0.7.7 起) |
| 最新候选 | 0.7.9(709):未签名 AAB + 同源测试 APK;设置里有「隐私政策」;Firebase 统计;核包 27 项全过(`npm run mobile:check`) |
| 分龄广告(#26) | 0.7.6 起,见 `docs/ADS_AGE.md` |
| 云存档 | 0.7.4 起代码就绪,0.7.7 正式包带上 Play 游戏服务项目 |
| 商店文字 | `store/listing.json`,15 种语言,已测 Play 长度限制 |
| 商店截图 | `npm run store:shots`,每语种 5 张 1080×1920 |
| 图标 / 置顶大图 | `store/icon_512.png`、`store/feature_graphic.png` |
| 隐私政策 | **已上线**:https://tengda-games-studio.pages.dev/games/block-spree/privacy/en/ 和 `/zh/`(0.7.9 版,含使用统计一节,2026-11-29 生效)。源文件 `store/privacy/privacy-{en,zh}.html` |
| 签名与内部测试 | 2026-11-29:0.7.9(709)用上传密钥签名(证书指纹与后台一致),已发布到 Play 内部测试轨道 |
| 应用内容 | 2026-11-29:11 项声明全部提交(隐私政策、广告、广告 ID、目标受众 13+、内容分级 ESRB E / PEGI 3 / IARC 3+、数据安全按 `docs/PLAY_CONSOLE.md` 第 4 节等);默认商品详情已保存 |
| 数据统计 | 0.7.9 起 Firebase(项目 block-spree-660c6),和广告同一年龄规则;AdMob 已关联、开了展示层级收入;GA 数据保留 2 个月、Google 信号关。见 `docs/MOBILE.md`「数据统计」 |

## 隐私页怎么更新

公司网站是 Cloudflare Pages「直接上传」项目 tengda-games-studio,每次部署整站替换。方块的两页已加进网站源码(`game-legal/block-spree/` + build.mjs 里 5 行),甜蜜三连的会话从同一份源码部署时也会带上。改政策:改 `store/privacy/` 两页 → 拷进网站源码 `game-legal/block-spree/` → `node build.mjs`、`node verify.mjs`、`node verify-block-spree.mjs` → `python package-site.py` → 后台 Create deployment(Production)上传 zip → 用 curl 核对两页和其它游戏页面都在。**部署前先确认网站其它页面与线上一致**(别的游戏可能刚部署过新版本)。

## 下一步

1. ~~0.7.8 隐私政策行、0.7.9 Firebase 统计 + 隐私政策重新部署~~ 已完成。
2. ~~签名、内部测试、应用内容、商品详情~~ 已完成(2026-11-29)。待看 709 的发布前报告。
3. ~~Play 游戏服务凭据、Saved Games、测试员~~ 已设好;Play 游戏服务项目在正式上线时一起「发布」。用内测轨道包验同步/恢复/冲突。
4. 真机:按 `docs/MOBILE_TEST.md` 第 7 节逐档看广告(年龄 × 国家),第 6.8 节看云存档。
5. 正式轨道:国家/地区 = 海外全部 + 其他(除中国大陆),提交审核。
