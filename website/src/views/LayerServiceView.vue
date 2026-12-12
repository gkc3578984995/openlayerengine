<script setup lang="ts">
import { ref } from 'vue';
import ApiReference from '../components/docs/ApiReference.vue';
import ApiTable from '../components/docs/ApiTable.vue';
import CodeBlock from '../components/docs/CodeBlock.vue';
import ExampleBlock from '../components/docs/ExampleBlock.vue';
import PageAnchor from '../components/docs/PageAnchor.vue';
import PublicApiSection from '../components/docs/PublicApiSection.vue';
import LayerKindsDemo from '../examples/LayerKindsDemo.vue';
import layerKindsSource from '../examples/LayerKindsDemo.vue?raw';
import LayerServiceDemo from '../examples/LayerServiceDemo.vue';
import layerServiceSource from '../examples/LayerServiceDemo.vue?raw';
import TileZoomDemo from '../examples/TileZoomDemo.vue';
import tileZoomSource from '../examples/TileZoomDemo.vue?raw';
import TileWmsDemo from '../examples/TileWmsDemo.vue';
import tileWmsSource from '../examples/TileWmsDemo.vue?raw';
import { extractExampleSnippet } from '../utils/exampleSource';

const layerServiceSnippet = extractExampleSnippet(layerServiceSource, 'layer-lifecycle');
const layerKindsSnippet = extractExampleSnippet(layerKindsSource, 'layer-kinds');
const tileZoomSnippet = extractExampleSnippet(tileZoomSource, 'tile-zoom');
const tileWmsSnippet = extractExampleSnippet(tileWmsSource, 'tile-wms');
const layerServiceDemoRef = ref<InstanceType<typeof LayerServiceDemo> | null>(null);
const layerKindsDemoRef = ref<InstanceType<typeof LayerKindsDemo> | null>(null);
const resetLayerServiceDemo = () => layerServiceDemoRef.value?.reset();
const focusLayerServiceDemo = () => layerServiceDemoRef.value?.focus();
const resetLayerKindsDemo = () => layerKindsDemoRef.value?.reset();
const focusLayerKindsDemo = () => layerKindsDemoRef.value?.focus();

const activeSpec = ref('vector');

const anchors = [
  { id: 'overview', label: '图层模型' },
  { id: 'layer-specs', label: '创建配置' },
  { id: 'example-tile-zoom', label: '按缩放切换影像' },
  { id: 'example-tile-wms', label: '创建分块 WMS 图层' },
  { id: 'example-layer-management', label: '创建、查询与更新图层' },
  { id: 'example-layer-kinds', label: 'Vector、Tile、Native 与所有权' },
  {
    id: 'api',
    label: 'Layers API',
    children: [
      { id: 'api-layer-service', label: 'LayerService' },
      { id: 'api-layer-properties', label: 'Layer 属性' },
      { id: 'api-layer-methods', label: 'Layer 方法' }
    ]
  },
  { id: 'api-complete', label: '完整公开 API' },
  { id: 'ownership', label: '所有权与状态真源' },
  { id: 'related-types', label: '相关导出类型' }
];

const methodColumns = [
  { prop: 'name', label: '方法', width: 180, presentation: 'method' as const },
  { prop: 'params', label: '参数', width: 280, linkTypes: true },
  { prop: 'returns', label: '返回值', width: 230, linkTypes: true },
  { prop: 'desc', label: '说明', width: 360 }
];

const serviceRows = [
  {
    anchor: 'api-method-add',
    href: '/api/types#api-type-layer-service-method-add',
    name: 'add',
    params: 'spec: PublicLayerSpec',
    returns: 'Layer',
    desc: '按配置创建图层。分段 XYZ 共用一个 ID 和句柄，非法创建参数抛出 InvalidArgumentError'
  },
  {
    anchor: 'api-method-get',
    href: '/api/types#api-type-layer-service-method-get',
    name: 'get',
    params: 'id: string',
    returns: 'Layer | undefined',
    desc: '按 ID 获取活动图层句柄'
  },
  {
    anchor: 'api-method-query',
    href: '/api/types#api-type-layer-service-method-query',
    name: 'query',
    params: 'kind?: LayerKind',
    returns: 'readonly Layer[]',
    desc: '按注册顺序查询。省略 kind 时返回全部图层，分段影像作为一个 tile 图层返回'
  },
  {
    anchor: 'api-method-remove',
    href: '/api/types#api-type-layer-service-method-remove',
    name: 'remove',
    params: 'id: string',
    returns: 'boolean',
    desc: '按 ID 移除；不存在时返回 false'
  },
  {
    anchor: 'api-method-clear',
    href: '/api/types#api-type-layer-service-method-clear',
    name: 'clear',
    params: '—',
    returns: 'void',
    desc: '先预检全部图层；任一图层仍承载 Element 时整次失败，不移除任何图层'
  }
];

const propertyColumns = [
  { prop: 'name', label: '属性', width: 170, presentation: 'property' as const },
  { prop: 'type', label: '类型', width: 240, linkTypes: true },
  { prop: 'desc', label: '说明', width: 370 }
];

const layerProperties = [
  { anchor: 'api-property-id', href: '/api/types#api-type-layer-property-id', name: 'id', type: 'string', desc: '图层唯一 ID' },
  {
    anchor: 'api-property-state',
    href: '/api/types#api-type-layer-property-state',
    name: 'state',
    type: 'Readonly<LayerState>',
    desc: '不可变状态快照'
  },
  {
    anchor: 'api-property-kind',
    href: '/api/types#api-type-layer-property-kind',
    name: 'kind',
    type: 'LayerKind',
    desc: 'vector、tile 或 native'
  },
  {
    anchor: 'api-property-visible',
    href: '/api/types#api-type-layer-property-visible',
    name: 'visible',
    type: 'boolean',
    desc: '图层的业务显隐开关。设为 true 时仍受视图缩放范围约束'
  },
  {
    anchor: 'api-property-opacity',
    href: '/api/types#api-type-layer-property-opacity',
    name: 'opacity',
    type: 'number',
    desc: '当前透明度，范围 0–1'
  },
  {
    anchor: 'api-property-z-index',
    href: '/api/types#api-type-layer-property-z-index',
    name: 'zIndex',
    type: 'number | undefined',
    desc: '当前层级'
  },
  {
    anchor: 'api-property-ol-layer',
    href: '/api/types#api-type-layer-property-ol-layer',
    name: 'olLayer',
    type: 'BaseLayer',
    desc: '供 OpenLayers 集成使用的根图层。分段 XYZ 返回稳定的 LayerGroup'
  }
];

const layerMethods = [
  {
    anchor: 'api-method-layer-update',
    href: '/api/types#api-type-layer-method-update',
    name: 'update',
    params: 'patch: LayerPatch',
    returns: 'void',
    desc: '原子更新显隐、透明度或层级。分段影像的所有子层共同生效，缩放范围在创建时指定'
  },
  {
    anchor: 'api-method-layer-show',
    href: '/api/types#api-type-layer-method-show',
    name: 'show',
    params: '—',
    returns: 'void',
    desc: '打开显隐开关，按当前视图缩放选择可见影像'
  },
  {
    anchor: 'api-method-layer-hide',
    href: '/api/types#api-type-layer-method-hide',
    name: 'hide',
    params: '—',
    returns: 'void',
    desc: '隐藏整层，包括该层的所有影像分段'
  },
  {
    anchor: 'api-method-layer-remove',
    href: '/api/types#api-type-layer-method-remove',
    name: 'remove',
    params: '—',
    returns: 'void',
    desc: '移除当前图层；句柄上的重复调用幂等'
  }
];

const vectorCode = `const business = earth.layers.add({
  kind: 'vector',
  id: 'business',
  visible: true,
  opacity: 1,
  zIndex: 10,
  wrapX: true,
  declutter: false
});`;

const tileCode = `const imagery = earth.layers.add({
  kind: 'tile',
  preset: 'xyz',
  bands: [
    { maxZoom: 10, url: '/tiles/overview/{z}/{x}/{y}.jpg' },
    { minZoom: 10, maxZoom: 20, url: '/tiles/detail/{z}/{x}/{y}.jpg' }
  ]
});
imagery.update({ opacity: 0.8 });`;

const wmsCode = `earth.layers.add({
  kind: 'tile',
  preset: 'tile-wms',
  url: '/maps/wms',
  params: { LAYERS: 'basemap:roads', TILED: true },
  serverType: 'geoserver'
});`;

const wmtsCode = `import WMTSCapabilities from 'ol/format/WMTSCapabilities.js';
import WMTS, { optionsFromCapabilities } from 'ol/source/WMTS.js';

const response = await fetch('/maps/wmts?SERVICE=WMTS&REQUEST=GetCapabilities');
if (!response.ok) throw new Error('读取 WMTS 服务描述失败');
const capabilities = new WMTSCapabilities().read(await response.text());
const options = optionsFromCapabilities(capabilities, {
  layer: 'imagery',
  matrixSet: 'EPSG:3857'
});
if (!options) throw new Error('找不到指定的 WMTS 图层');
earth.layers.add({ kind: 'tile', source: new WMTS(options), ownership: 'earth' });`;

const nativeCode = `import MVT from 'ol/format/MVT.js';
import VectorTileLayer from 'ol/layer/VectorTile.js';
import VectorTileSource from 'ol/source/VectorTile.js';

const source = new VectorTileSource({
  format: new MVT(),
  url: '/points/{z}/{x}/{y}',
  maxZoom: 14
});
const handle = earth.layers.add({
  kind: 'native',
  layer: new VectorTileLayer({ source, maxZoom: 18 }),
  ownership: 'earth'
});

// 页面退出时移除注册的 Layer，并释放调用方创建的 Source。
function disposePoints() {
  handle.remove();
  source.dispose();
}`;
</script>

<template>
  <div class="doc-page-layout">
    <article class="doc-page">
      <header class="doc-hero">
        <span class="doc-hero__eyebrow">核心</span>
        <h1>图层（Layers）</h1>
        <p>earth.layers 接受判别式配置创建图层，并返回只读状态驱动的 Layer 句柄；业务状态通过句柄更新，不依赖 OpenLayers 对象反向同步。</p>
      </header>

      <section id="overview" class="doc-prose">
        <h2 class="doc-h2">图层模型</h2>
        <el-row :gutter="16" class="core-stat-grid">
          <el-col :xs="24" :sm="8"
            ><el-statistic title="公开图层类型" :value="3"><template #suffix>种</template></el-statistic></el-col
          >
          <el-col :xs="24" :sm="8"
            ><el-statistic title="初始默认图层" :value="1"><template #suffix>个</template></el-statistic></el-col
          >
          <el-col :xs="24" :sm="8"
            ><el-statistic title="状态真源" :value="1"><template #suffix>份 LayerState</template></el-statistic></el-col
          >
        </el-row>
        <el-alert type="info" :closable="false" show-icon title="每个 Earth 初始包含 default 矢量图层">
          <code>earth.layers.query()</code> 会包含它；Element 未指定 layerId 时使用该图层。default 被移除后，后续创建默认归属的 Element 会按需重建它。
        </el-alert>
      </section>

      <section id="layer-specs" class="doc-prose">
        <h2 class="doc-h2">创建配置</h2>
        <p>
          <ApiReference kind="type" to="/api/types#api-type-public-layer-spec">PublicLayerSpec</ApiReference>
          是三个分支的联合类型。先用 <code>kind</code> 区分图层，再填写对应数据源字段。
        </p>
        <el-tabs v-model="activeSpec" class="core-spec-tabs">
          <el-tab-pane label="Vector" name="vector">
            <p>
              <ApiReference kind="type" to="/api/types#api-type-vector-layer-spec">VectorLayerSpec</ApiReference> 由引擎创建 VectorSource，适合承载 Element。
            </p>
            <CodeBlock :code="vectorCode" lang="ts" />
          </el-tab-pane>
          <el-tab-pane label="Tile" name="tile">
            <p>
              <ApiReference kind="type" to="#api-type-tile-layer-spec">TileLayerSpec</ApiReference> 支持 OSM、XYZ、compact-xyz、tile-wms 和原生瓦片数据源。 XYZ
              的 <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-2-property-url">url</ApiReference>、
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-3-property-tile-url-function">tileUrlFunction</ApiReference>、
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-6-property-bands">bands</ApiReference>
              三选一。分段时在各段填写地址、缩放范围和可选署名。
            </p>
            <CodeBlock :code="tileCode" lang="ts" />
          </el-tab-pane>
          <el-tab-pane label="分块 WMS" name="wms">
            <p>
              <code>tile-wms</code> 接收服务地址和
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-7-property-params">params</ApiReference>， 其中
              <code>LAYERS</code> 是服务发布的图层名。其余请求参数可使用字符串、布尔值或有限数。可选
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-7-property-server-type">serverType</ApiReference>
              支持 geoserver、mapserver、qgis 和 carmentaserver。可用
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-7-property-attributions">attributions</ApiReference> 标注数据来源。
            </p>
            <CodeBlock :code="wmsCode" lang="ts" />
          </el-tab-pane>
          <el-tab-pane label="WMTS 数据源" name="wmts">
            <p>
              按服务描述选择图层和瓦片矩阵集，将创建好的 OpenLayers <code>WMTS</code> 实例传给
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-5-property-source">source</ApiReference>。示例将数据源的释放交给 Earth。
            </p>
            <CodeBlock :code="wmtsCode" lang="ts" />
          </el-tab-pane>
          <el-tab-pane label="Native" name="native">
            <p>
              <ApiReference kind="type" to="#api-type-native-layer-spec">NativeLayerSpec</ApiReference> 的
              <ApiReference kind="property" to="#api-type-native-layer-spec-property-layer">layer</ApiReference> 接收完整的原生图层。本例用 MVT
              解码矢量瓦片，数据源最高请求 14 级，图层在视图超过 18 级时隐藏。将地址替换为你自己的 MVT 服务即可。
            </p>
            <CodeBlock :code="nativeCode" lang="ts" />
            <p>打印时遵循<router-link to="/components/services/print#native-layer-printing">原生图层的打印约定</router-link>。</p>
          </el-tab-pane>
        </el-tabs>
      </section>

      <section id="example-tile-zoom" class="doc-prose">
        <ExampleBlock title="按缩放切换影像" :source="tileZoomSource" :snippet="tileZoomSnippet">
          <template #description>
            <p>
              所有瓦片图层的 <ApiReference kind="property" to="#api-type-tile-layer-common-spec-property-min-zoom">minZoom</ApiReference> 为开下界，
              <ApiReference kind="property" to="#api-type-tile-layer-common-spec-property-max-zoom">maxZoom</ApiReference> 为闭上界。
              省略任一端表示该方向无限制，省略两端表示所有可达级别。点击 10 和 10.1 可观察连续视图缩放跨过边界时的变化。
            </p>
            <p>
              独立调用 <ApiReference kind="method" to="#api-method-add">add</ApiReference> 时，范围重叠的图层按层级和透明度叠加。 同一组
              <ApiReference kind="property" to="#api-type-tile-layer-spec-variant-6-property-bands">bands</ApiReference>
              按缩放升序排列，允许空档，空档内显示下方图层或地图背景。 父层范围与每段取交集；空数组、乱序、重叠或与父层完全错开的分段会在创建时抛出
              <ApiReference kind="type" to="/api/types#api-type-invalid-argument-error">InvalidArgumentError</ApiReference>。
              显式端点须为有限数，下界须小于上界。
            </p>
            <p>
              <ApiReference kind="property" to="#api-property-visible">visible</ApiReference> 表示显隐开关。
              <ApiReference kind="method" to="#api-method-layer-hide">hide</ApiReference> 隐藏整张底图，
              <ApiReference kind="method" to="#api-method-layer-show">show</ApiReference> 恢复范围判定。
              <ApiReference kind="method" to="#api-method-layer-remove">remove</ApiReference> 一次移除整组。
            </p>
          </template>
          <template #preview><TileZoomDemo /></template>
        </ExampleBlock>
      </section>

      <section id="example-tile-wms" class="doc-prose">
        <ExampleBlock title="创建分块 WMS 图层" :source="tileWmsSource" :snippet="tileWmsSnippet">
          <template #description>
            <p>
              示例通过 <ApiReference kind="method" to="#api-method-add">add</ApiReference> 创建分块 WMS 图层，由站内固定瓦片响应 GetMap 请求。
              业务中请填写实际的服务地址和图层名。跨域部署时，服务需要允许浏览器的 CORS 请求。
            </p>
          </template>
          <template #preview><TileWmsDemo /></template>
        </ExampleBlock>
      </section>

      <section id="example-layer-management" class="doc-prose">
        <ExampleBlock
          title="创建、查询与更新图层"
          :source="layerServiceSource"
          :snippet="layerServiceSnippet"
          show-reset
          show-focus
          @reset="resetLayerServiceDemo"
          @focus="focusLayerServiceDemo"
        >
          <template #description>
            <p>
              示例通过 <ApiReference kind="method" to="#api-method-add">add</ApiReference> 创建业务图层，用
              <ApiReference kind="method" to="#api-method-query">query</ApiReference> 展示实时列表，并调用 Layer 的
              <ApiReference kind="method" to="#api-method-layer-update">update</ApiReference>、
              <ApiReference kind="method" to="#api-method-layer-show">show</ApiReference>、
              <ApiReference kind="method" to="#api-method-layer-hide">hide</ApiReference> 调整展示状态。
            </p>
            <p>
              示例将 <ApiReference kind="type" to="#api-type-layer">Layer</ApiReference> 直接保存在 Vue 的 <code>reactive()</code> 状态中。 移除时读取句柄的
              <ApiReference kind="property" to="#api-property-id">id</ApiReference>，再调用
              <ApiReference kind="method" to="#api-method-remove">layers.remove</ApiReference>。Vue 会跟踪句柄的赋值和替换。
            </p>
          </template>
          <template #preview><LayerServiceDemo ref="layerServiceDemoRef" /></template>
        </ExampleBlock>
      </section>

      <section id="example-layer-kinds" class="doc-prose">
        <ExampleBlock
          title="Vector、Tile、Native 与所有权"
          :source="layerKindsSource"
          :snippet="layerKindsSnippet"
          show-reset
          show-focus
          @reset="resetLayerKindsDemo"
          @focus="focusLayerKindsDemo"
        >
          <template #description>
            <p>
              示例并列创建三种 <ApiReference kind="type" to="/api/types#api-type-public-layer-spec">PublicLayerSpec</ApiReference>：蓝色纹理圆来自 Earth
              vector，橙色点来自 external native，底图来自部署期配置。使用
              <ApiReference kind="method" to="#api-method-layer-remove">Layer.remove</ApiReference> 移除句柄，并通过
              <ApiReference kind="method" to="#api-method-clear">LayerService.clear</ApiReference>
              对比验证原子失败与解除占用后的成功清理。直接调用时只要一个图层仍承载 Element，所有图层都会原样保留。
            </p>
          </template>
          <template #preview><LayerKindsDemo ref="layerKindsDemoRef" /></template>
        </ExampleBlock>
      </section>

      <section id="api" class="doc-prose">
        <h2 class="doc-h2">Layers API</h2>
        <h3 id="api-layer-service" class="doc-h3">LayerService</h3>
        <ApiTable :columns="methodColumns" :rows="serviceRows" />

        <el-alert class="doc-prose__alert" type="warning" :closable="false" show-icon title="Layer 是服务返回的句柄">
          通过 <ApiReference kind="method" to="#api-method-add">add</ApiReference>、 <ApiReference kind="method" to="#api-method-get">get</ApiReference> 或
          <ApiReference kind="method" to="#api-method-query">query</ApiReference> 获得句柄。请将自定义属性存放在业务状态中。
        </el-alert>
        <p>
          <ApiReference kind="method" to="#api-method-layer-remove">Layer.remove</ApiReference> 只操作该句柄对应的图层。同 ID 重新注册后，旧句柄无法移除新图层。
          <ApiReference kind="method" to="#api-method-remove">layers.remove</ApiReference> 则按 ID 移除当前注册的图层。
        </p>

        <h3 id="api-layer-properties" class="doc-h3">Layer 属性</h3>
        <ApiTable :columns="propertyColumns" :rows="layerProperties" />

        <h3 id="api-layer-methods" class="doc-h3">Layer 方法</h3>
        <ApiTable :columns="methodColumns" :rows="layerMethods" />
      </section>

      <PublicApiSection
        section-id="api-complete"
        title="完整公开 API"
        description="完整展示 LayerService、Layer 句柄，以及 vector、tile、native 的全部判别分支、状态、Patch、所有权和瓦片地址函数。"
        :type-names="[
          'LayerService',
          'Layer',
          'LayerState',
          'LayerPatch',
          'LayerKind',
          'LayerOwnership',
          'PublicLayerSpec',
          'VectorLayerSpec',
          'TileLayerCommonSpec',
          'TileLayerSpec',
          'NativeLayerSpec',
          'TileUrlFunction'
        ]"
      />

      <section id="ownership" class="doc-prose">
        <h2 class="doc-h2">所有权与状态真源</h2>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="external">默认值。Earth 移除或销毁时只解绑原生图层/数据源，不 dispose 调用方资源。</el-descriptions-item>
          <el-descriptions-item label="earth">资源成功交接后由 Earth 持有，在移除或销毁时负责 dispose。</el-descriptions-item>
          <el-descriptions-item label="preset">Earth 管理 OSM、XYZ（含各分段）、compact-xyz、tile-wms 和引擎创建的 VectorSource。</el-descriptions-item>
        </el-descriptions>
        <p>
          native 使用 earth 所有权时，Earth 释放传入的 Layer，调用方负责自己创建的 Source。Native 图层初次挂载时会捕获展示状态；之后直接修改
          <ApiReference kind="property" to="#api-property-ol-layer">olLayer</ApiReference> 不会反向写入
          <ApiReference kind="property" to="#api-property-state">Layer.state</ApiReference>。需要持久变更时调用
          <ApiReference kind="method" to="#api-method-layer-update">Layer.update</ApiReference>。
        </p>
      </section>

      <section id="related-types" class="doc-prose">
        <h2 class="doc-h2">相关导出类型</h2>
        <div class="core-type-links">
          <ApiReference kind="type" to="/api/types#api-type-layer-service">LayerService</ApiReference>
          <ApiReference kind="type" to="/api/types#api-type-layer">Layer</ApiReference>
          <ApiReference kind="type" to="/api/types#api-type-layer-state">LayerState</ApiReference>
          <ApiReference kind="type" to="/api/types#api-type-layer-patch">LayerPatch</ApiReference>
          <ApiReference kind="type" to="/api/types#api-type-public-layer-spec">PublicLayerSpec</ApiReference>
          <ApiReference kind="type" to="/api/types#api-type-layer-ownership">LayerOwnership</ApiReference>
        </div>
      </section>
    </article>

    <aside class="doc-page-layout__aside"><PageAnchor title="图层（Layers）" :items="anchors" /></aside>
  </div>
</template>
