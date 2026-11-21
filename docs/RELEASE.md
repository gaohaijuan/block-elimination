# 上线开发模式(微信小游戏 + 云开发)

用户 2026-11-21 要求:和《甜蜜三连》一样的上线开发模式 —— 微信小游戏、接入云开发、广告开关和广告位 ID 在云端控制,用微信开发者工具测启动速度和各页面。甜蜜三连的原始手册在 Windows 仓库 `docs/微信小游戏上架与广告接入操作手册.md`、`docs/remote-ads-config.md`,本文是本游戏的对应版本。

## 连接信息(src/config/cloud.ts)

| 参数 | 值 | 说明 |
|---|---|---|
| AppID | **待用户提供** | 本小游戏自己的 `wx…`,写进 `platforms/minigame/project.config.json`(现在是 touristappid,只能本地预览、不能用云) |
| 云环境 EnvId | **待用户提供** | 本 AppID 下的云环境;写进 `CLOUD_ENV_ID`。广告配置和在线排行榜共用这个环境 |
| 配置集合 / 文档 | `runtime_config` / `ads` | 不要改名 |
| 存档标识 | `wood-blocks.*.v1` | 线上升级保持不变 |

AppID、EnvId、广告位 ID 是客户端连接信息,不是密钥;AppSecret、上传密钥一律不进代码和包。`CLOUD_ENV_ID` 留空时:广告入口全部隐藏、在线排行榜不可用,游戏照常玩。

## 云端广告文档(runtime_config/ads)

```json
{ "_id": "ads", "schema": 1, "revision": 1, "enabled": false, "rewardedUnitId": "", "interstitialUnitId": "" }
```

- 五个字段必须都在、不能多;`schema` 固定 1;`revision` 正整数,**每次修改都 +1**;`enabled` 是布尔值;两个 ID 只能是空串或 `adunit-…`。
- 开广告:填 `rewardedUnitId`,`enabled` 改 true,`revision` +1。关广告:`enabled` 改 false,`revision` +1。插屏现在不用,留空。
- 集合权限:云开发控制台 → 文档型数据库 → 集合管理 → runtime_config → 权限设置 →“读取全部数据,不可修改数据 [ADMINWRITE]”。
- 所有激励视频入口(复活、+1 格、双倍金币、签到双倍、补体力、商城免费金币、道具获取)共用这一个广告位 ID。

## 客户端行为(src/services/remote-ads.ts,规则同甜蜜三连)

- 启动时并行读取,不挡启动;每次最多等 3 秒;前台每 60 秒刷新,回到前台立刻刷新。
- 读到的配置有效 5 分钟,失败不续期;过期或从没读到 → 广告关闭。
- 同一次运行里不接受更低的 `revision`,也不接受同一 `revision` 下不同的内容(所以每次改都要 +1)。
- 广告关闭时**入口直接隐藏**,不会变成免费领奖:关卡待选区只剩 3 格(已开的第 4 格本关照用)、失败弹窗没有“看视频复活”、结算没有“金币翻倍”、签到只剩普通签到、体力弹窗只剩金币补满、商城没有免费金币卡、道具获取只剩金币购买。
- 控制台日志 `[BlockAdsConfig] state=… revision=… enabled=… hasRewarded=…`(不打印 ID):`state=ready` 表示客户端读到了云文档,不等于真实广告播放成功。
- 浏览器预览加 `?ads=off` 可看广告关闭时的页面。

## 版本与发布

- 每修一个问题升一个版本(x.y.9 之后是 x.(y+1).0),桌面试玩快捷方式「方块消除 <版本>」同步更新。
- 构建:`npm run build` → `platforms/minigame`(微信小游戏工程,含 project.config.json、game.js、分包 art/fx)。
- 开发者工具测试(Windows,`cli.bat`):打开 `platforms/minigame`,量启动时间,逐页截图(主页、选关、游戏、结算、签到、体力、商城、设置、排行榜),看控制台无报错、`[BlockAdsConfig]` 状态正确。
- 上传、提审、发布由用户在微信后台做(或用户授权后用 CLI 上传)。
