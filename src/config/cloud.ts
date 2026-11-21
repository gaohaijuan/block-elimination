/**
 * 微信云开发连接信息(docs/RELEASE.md)。CLOUD_ENV_ID 填本小游戏自己 AppID 下的云环境 EnvId;
 * 留空 = 不连云:广告入口全部隐藏,在线排行榜不可用。这些是客户端连接信息,不是密钥。
 * 广告开关和广告位 ID 不写在这里,在云数据库 runtime_config/ads 文档里改,不用发版。
 */
export const CLOUD_ENV_ID = '';
export const REMOTE_ADS_SOURCE = { collection: 'runtime_config', document: 'ads' } as const;
