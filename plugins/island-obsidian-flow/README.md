# 曜石流光灵动岛

这是一个 `island.theme@1` 主题包，主色为曜石黑与青绿流光。应用后会实际设置圆角矩形形态、青绿色外壳、强回弹和利落展开动画。

主题插件会驱动宿主的形态与弹簧动画。插件卸载后，形态和回弹会恢复为灵动岛设置中的用户值。

## 后续扩展方向

- 主题插件负责颜色、透明度、胶囊/圆角矩形/方形/贴顶形态、动画速度、展开曲线和回弹强度。
- `island.compact@1` 插件负责紧凑态的小型内容。
- `island.expanded@1` 插件负责展开态的卡片或控制区。
- 宿主统一管理动画时序、最大尺寸、焦点和多个扩展的布局。

## 打包

```powershell
node kong-plugin-sdk/cli.mjs pack plugins/island-obsidian-flow --out plugins/island-obsidian-flow.kong
```
