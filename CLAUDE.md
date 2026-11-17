# 方块消除(block-elimination)接手入口

- 玩法正本:docs/GAMEPLAY.md;风格:docs/ART_STYLE.md;开发与打包:docs/DEVELOPMENT.md;进度:docs/ROADMAP.md。
- 分工:Claude 写代码与文档;Windows Codex 只做美术(image_gen)、测试配合与桌面打包;用户验收。
- 发布形态是微信小游戏;屏幕右上角胶囊按钮区域永远留空(layout.ts `hudRight`)。
- 每修一个问题升一个小版本(package.json),桌面快捷方式名「方块消除 <版本>」。
- 改规则先改 GAMEPLAY.md;改手感数值同步 GAMEPLAY.md §6 与 app.ts `FEEL`。
- 交付前:`npm run check`、`npm run bot`、本机截图自检。
