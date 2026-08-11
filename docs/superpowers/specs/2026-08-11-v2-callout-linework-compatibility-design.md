# 2.0 Callout 与 Linework 兼容性补充设计

## 文档状态

- 状态：已批准
- 日期：2026-08-11
- 批准记录：用户明确要求 Callout 兼容 `StyleSpec.linework`，在独立分支实施并接受独立审查
- 补充：2026-07-26-v2-callout-shape-design.md
- 补充：2026-07-17-v2-linework-style-factory-design.md
- 补充：2026-07-26-v2-linework-factory-casing-design.md

本文只补充 Callout 与 Linework 的组合契约。Element 状态真源、Callout 几何状态、Linework 数据结构、交互能力、动画合成和生命周期规则继续遵循既有已批准设计。

## 1. 兼容范围

1. Callout 的最终 presentation Polygon 声明为闭合路径轮廓；该轮廓包含框体和可见尾巴，`anchor` 位于框内时退化为框体矩形。
2. `lineStyles.polygon()` 生成的闭合 `linework` 可以用于 Callout，轨道、casing、decoration 和 `inlineText` 均沿最终 presentation Polygon 的唯一 outer ring 布局。
3. `lineStyles.polyline()` 的开放轮廓仍与 Callout 不兼容；闭合路径不接受 caps 的既有规则不变。
4. `fill`、必需的顶层 `text`、`callout.sizeMode` 可以与 `linework` 共存。`linework` 与顶层 `strokes`、`decorations` 继续互斥。
5. Callout 的公开 `geometryDetails.renderGeometry` 仍是 `[anchor, center]` 开放骨架；新增的闭合路径声明只描述最终展示轮廓，不改变状态、快照或公共几何详情。

## 2. 尺寸与文字布局

1. `sizeMode: 'screen'` 下 Linework 继续使用原始 CSS 像素尺寸。
2. 默认 `sizeMode: 'map'` 下，Linework 的全部长度量与框体使用同一个 `visualScale`：轨道宽度、offset、虚线长度与相位、casing、glyph 坐标与描边、重复间距、切口、路径文字字号、描边、背景 padding 和 gap 均同比缩放。
3. 缩放只属于展示派生，不改写 `StyleSpec`、Callout `size` 或 `referenceResolution`。
4. Callout 自动布局和 Edit 最小尺寸必须计入闭合 Linework 向 Polygon 内部侵入的最大 paint 厚度，避免内侧轨道或 casing 挤压顶层居中文字。外侧 paint 和仅在局部出现的 decoration 不扩大文字安全 inset。

## 3. 持久展示分层

持久 Callout 继续使用业务主层与 companion 文字层：

1. `base` 分区绘制 fill、casing、tracks、decoration 和透明命中走廊。若存在 `linework.inlineText`，base 仍按完整文本度量生成轨道切口，但不绘制路径文字。
2. `label` 分区绘制 Callout 顶层居中文字和 `linework.inlineText`，不重复绘制 fill、轨道、casing、decoration 或命中走廊。
3. `complete` 分区绘制完整 Callout 与两类文字，供 Draw、Edit、Transform、冻结帧和动画 presentation 复用。
4. companion 的既有运动门控同时覆盖居中文字与路径文字；主层在连续缩放或旋转期间继续复用缓存。

## 4. 验证门槛

至少覆盖：

- Callout 接受闭合 Linework、拒绝开放 Linework，Point 与 Circle 的既有限制不变。
- 框外和框内 anchor 的完整 outer ring，fill 与 Linework 组合，以及 Store、Draw、Style patch 和打印入口的一致校验。
- base、label、complete 三个分区；路径文字切口保留且文字不丢失、不重复。
- `map` 与 `screen` 模式下 tracks、casing、dash、glyph、重复间距、切口和路径文字的同比缩放。
- 自动尺寸、横向 resize 和最小高度计入 Linework 内侧 paint。
- FeatureBinding、动画 presentation、命中、View 运动门控和销毁继续满足既有资源与对象稳定性约束。
- 用户文档、运行示例、公共 API 说明和迁移说明同步更新，并完成独立代码审查。
