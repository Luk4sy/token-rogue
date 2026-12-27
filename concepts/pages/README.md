# 开始页

原稿 title.png。导出方式见 [场地说明](../aquarium/README.md)。title-safe.png 白框标明通用安全区，绿框保护脸和游戏名，金框留给 UI。见 review 目录中的 [720p](../aquarium/review/title1280.png) 和 [1080p](../aquarium/review/title1920.png) 实机截图。

三张 WebP 都是 1920×1080，底图本身包含完整角色和游戏名。发尾以 (672,356.4) 为中心，左右摆动各 1°。水光层包含额外的水珠。UI 在 PageBackdrop.tsx 的 TITLE_DYNAMIC_LAYERS 中加入以下两项即可启用。当前只在测试浏览器中试装过，正式入口默认仅加载底图。

```ts
{ kind: "hair", file: "title_hair.webp", transformOrigin: "35% 33%" },
{ kind: "fx", file: "title_fx.webp" },
```
