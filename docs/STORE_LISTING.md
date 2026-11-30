# Google Play 商店资料(0.7.6 起)

在 Play 后台「主要商品详情」逐语言粘贴(上架由本项目自己做,见 docs/LAUNCH_STATUS.md)。

## 文字:store/listing.json

- 15 种语言,键是 Play 后台的语言代码(en-US、zh-CN、zh-TW、ja-JP、ko-KR、es-ES、pt-BR、fr-FR、de-DE、it-IT、ru-RU、tr-TR、id、th、vi),每种有 `title`(≤30 字)、`short`(简短说明 ≤80)、`full`(完整说明 ≤4000)。默认语言用 en-US。
- `npm test` 里的 tests/store-listing.test.ts 检查:语言数 = 游戏语言数、长度在 Play 限制内、标题含 Block Spree、说明里的关卡数 = 游戏实际关卡数(200)、语言数 = 15、写的是 8×8 棋盘。改关卡数或语言后要同步改说明。
- 只写游戏里确实有的:200 关、无倒计时、无尽模式、五种道具(提示/旋转/换块/炸弹/推土机)、木箱/薄冰/炸弹/星星方块/颜色目标、签到/每日任务/三星宝箱、离线可玩、15 种语言;广告说明:看视频领奖励是自愿的,一次性「去广告」去掉广告(含关后插屏)并免看领取。云存档要等 Play 游戏服务项目 ID 填进正式包后再写进说明。

## 截图:npm run store:shots

- `node scripts/store-shots.mjs` 生成每种语言 5 张 1080×1920 PNG 到 `.local/store-shots/<语言>/`:1 主页、2 选关地图(进度停在第 30 关之后的第一个木箱关)、3 关卡进行中(用游戏自己的落子规则真实走棋,刚消完一行的那一刻)、4 三星过关、5 商城。
- 截图不进仓库(体积大);交付时拷到桌面「待验收-方块消除\商店截图-<版本>」。
- 已有:store/icon_512.png(512×512 图标)、store/feature_graphic.png(1024×500 置顶大图)。

## 后台还要做的(上架由本项目自己做)

1. 主要商品详情:按语言粘贴 listing.json,上传图标、置顶大图、每种语言的截图(至少 2 张,建议 5 张)。
2. 应用内容:隐私政策网址 https://tengda-games-studio.pages.dev/games/block-spree/privacy/en/(801 用;过审后改为 https://www.tengdagames.com/games/block-spree/privacy/en/,由项目窗口改)、广告(有)、目标受众 13+(见 PLAY_CONSOLE.md 7b、docs/ADS_AGE.md)、数据安全、内容分级问卷。
3. 正式轨道国家/地区:海外全部 + 其他(除中国大陆)。
