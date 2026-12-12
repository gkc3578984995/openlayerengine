# 瓦片图层缩放范围、分段影像与原生底图接入

状态：已批准。本文补充 2.0 Element Kernel 架构设计第 6 节，沿用地图打印的快照、可见性和资源所有权约定。

## 使用场景与方案选择

用户缩放同一张影像底图时，远景和近景分别来自两套 XYZ 服务。一次添加返回一个 Layer 句柄，业务方可以整体调整透明度、显隐、排序和移除。两个独立图层适合在图层面板中分别控制影像，代价是调用方需要分别管理句柄。按瓦片 URL 回调中的 z 拼接地址适合服务端目录分级，连续的 View zoom 和瓦片级别可能不同。

建议同时支持单层可见范围和 XYZ 分段，两者复用 OpenLayers 的图层缩放语义。外部 WMTS 数据源与原生 MVT 图层沿用现有注入入口。为常见的分块 WMS 服务提供声明式创建方式。

## 创建参数

```ts
const imagery = earth.layers.add({
  kind: 'tile',
  id: 'imagery',
  preset: 'xyz',
  bands: [
    { maxZoom: 10, url: '/tiles/overview/{z}/{x}/{y}.jpg' },
    { minZoom: 10, maxZoom: 20, url: '/tiles/detail/{z}/{x}/{y}.jpg' }
  ]
});
imagery.update({ opacity: 0.8 });

earth.layers.add({
  kind: 'tile',
  preset: 'tile-wms',
  url: '/maps/wms',
  params: { LAYERS: 'basemap:roads', TILED: true },
  serverType: 'geoserver'
});
```

- TileLayerCommonSpec 可设置 minZoom 和 maxZoom。显式值须为有限数，两个端点同时存在时下界必须小于上界。省略端点表示对应方向无限制。可见范围为 (minZoom, maxZoom]。上述示例在 10 使用远景，在 10.1 和 20 使用近景，超过 20 不显示。visible 继续表示业务显隐开关。
- XYZ 支持三种互斥的来源配置：url、tileUrlFunction 或 bands。bands 必须是非空只读数组，每段仅包含非空 url、可选 minZoom、maxZoom 和 attributions。数组按范围从小到大排列，拒绝乱序或重叠，允许相邻区间共用边界。空档显示下方图层。段级署名沿用既有 XYZ 格式，在 bands 分支仅在段上填写。整体范围与段范围取交集。
- 分段使用标准 OL LayerGroup 和每段独立的 TileLayer、Source。olLayer 返回稳定的根图层，get/list 与 LayerService 只登记这一层。跨段后按 OL 正常的瓦片加载周期显示目标段。各段缓存和版权信息由各自的数据源管理。
- tile-wms 要求非空 url 和普通 params 对象，其中 LAYERS 为非空字符串。其余参数值接受字符串、布尔值或有限数。可选 serverType 沿用 OL 10.9 的四个公开取值 geoserver、mapserver、carmentaserver、qgis。可选 attributions 沿用 XYZ 格式。Adapter 通过 TileWMS 创建数据源，以匿名 CORS 模式加载跨域瓦片，允许已配置 CORS 的服务参与打印。瓦片预设创建的资源均由 Earth 管理。
- 缩放范围、来源和分段属于创建参数。LayerPatch 仍负责 visible、opacity、zIndex；LayerState 保持现有展示状态语义。参数归一化时复制嵌套数据，非法参数用现有 InvalidArgumentError 报告。

## 缩放选择、冲突和缺省

按当前 View 的连续 zoom 值判断，包含负数和小数。对指定下界执行严格大于判断，对指定上界执行小于等于判断。所有 tile 创建方式共享该规则，包括 XYZ 地址、XYZ 回调、分段 XYZ、OSM、compact-xyz、tile-wms 和传入的兼容原生 TileSource。View 自身能到达的缩放范围与瓦片源的级别配置各自独立。

| 配置 | zoom 命中条件 |
| --- | --- |
| 省略两个端点 | 所有可到达的级别 |
| 仅 maxZoom: 10 | z ≤ 10，包括 0 |
| 仅 minZoom: 10 | z > 10，包括 10.1 |
| minZoom: 10，maxZoom: 20 | 10 < z ≤ 20 |

独立调用 add 创建的每一层各自判定。多个独立图层同时命中时，按已有 zIndex、添加顺序和透明度叠加，这使底图和注记可以长期共存。单层未命中或多个图层之间留有空档时，地图显示其余可见内容；若没有可见内容，则看到地图背景。缩回范围内即可再次显示。hide 优先于范围，show 恢复范围判定。

一次 add 的 XYZ bands 表示单选。整组与各段先分别校验，再取交集。以下为创建期约定：

- 一个分段合法，可以省略两个端点。多个分段中，省略下界仅适用于首段，省略上界仅适用于末段。一个全范围分段与任何其他分段都会重叠。
- A 到 10、B 从 10 开始是合法相邻；A 到 12、B 从 10 开始是重叠；A 到 8、B 从 10 开始则允许 (8, 10] 留空。范围外需要持续显示的底图可以作为独立图层放在下方。
- 全组上下界可裁剪部分分段。某段与整组完全没有交集时报告配置错误。View 当前 zoom 落在范围外属于正常状态，允许创建。
- 非空数组、端点类型与顺序、段的排序与重叠在挂载前检查。上下界相等、上下界倒置、显式 undefined、null、字符串、NaN 或无穷值均按非法端点处理。重复范围和空数组都拒绝。错误沿用 InvalidArgumentError；涉及分段时指出 bands 的索引和冲突字段。失败的 add 不注册句柄或遗留资源，之前成功添加的独立图层仍有效。
- 跨段只决定应该显示哪套数据。目标瓦片正在加载或服务报错时，沿用 OL 的加载和错误行为。首版的容错包括创建校验、失败回滚和允许配置底层底图；跨服务重试、保留上一段影像直至目标就绪属于另行定义的加载策略。

## 原生资源

原生 WMTS 实例通过 `earth.layers.add({ kind: 'tile', source })` 添加。使用 GetCapabilities 时，由调用方解析后再创建 Source。原生 MVT 通过 `earth.layers.add({ kind: 'native', layer })` 添加，layer 是配置 VectorTileSource 和 MVT 格式的 VectorTileLayer。数据源的 maxZoom 控制服务可请求的瓦片级别，图层的 maxZoom 控制视图可见范围。

公共门面接收原生对象并登记不透明引用，Core 只保存普通数据和引用。原生资源默认 external，Earth 解绑，调用方释放。native 的 earth 所有权只转移传入的 Layer；单独创建的 Source 按原有所有权处理。MVT 图层的打印继续遵循 native 图层的可打印副本约定。

## 生命周期和打印

Adapter 负责在添加失败、remove、clear 和 destroy 时逐项释放已创建的分段图层和数据源。重试同一 ID 前应已撤销失败注册。通过根图层应用业务显隐和透明度，使用 OL 公共缩放约束选择子层。打印按任务的目标分辨率计算 View zoom，在快照中保留该比例下实际参与的影像，沿用标准组和瓦片图层的打印路径。

## 文档、验证与审计

更新图层创建页面的参数、互斥字段、属性和方法示例。展示单层范围、统一操作分段图层、TileWMS、WMTS Source 和原生 MVT Layer 的用法。运行示例使用部署期地图源配置或本地测试资源，遵循 website/AGENTS.md 的统一底图工厂、页内链接和示例源码要求。

验证类型互斥、运行时校验、连续和整数缩放边界、空档、隐藏与恢复、注册回滚、所有权、销毁和打印目标缩放范围。运行 npm run verify 和 npm run docs:build，检查更新的示例。实现完成后由未参与实现的审阅者独立核对代码、测试、公开 API 和文档，修复发现的问题并重跑受影响的验证。
