<script setup lang="ts">
import ApiReference from '../../components/docs/ApiReference.vue';
import ApiTable from '../../components/docs/ApiTable.vue';
import CodeBlock from '../../components/docs/CodeBlock.vue';
import ExampleBlock from '../../components/docs/ExampleBlock.vue';
import PageAnchor from '../../components/docs/PageAnchor.vue';
import PublicApiSection from '../../components/docs/PublicApiSection.vue';
import PrintDemo from '../../examples/services/PrintDemo.vue';
import printSource from '../../examples/services/PrintDemo.vue?raw';
import { extractExampleSnippet } from '../../utils/exampleSource';

const printSnippet = extractExampleSnippet(printSource, 'print-workflows');

const headlessExtentCode = `const session = earth.print.create({
  initialSpec: {
    range: {
      source: { mode: 'extent', extent: [12_900_410.66, 4_792_506.17, 12_995_943.91, 4_911_660.28] },
      scale: { mode: 'fit' }
    },
    paper: {
      size: { widthMm: 320, heightMm: 180 },
      orientation: 'landscape',
      marginMm: 12,
      dpi: 300
    },
    layout: {
      classification: '内部资料',
      title: '指定范围专题图',
      subtitle: 'headless extent 集成示例',
      date: '2026-07-27',
      issuer: '城市运行中心'
    }
  }
});

try {
  await session.selectArea();
  const png = await session.export({ format: 'png' });
  // png.blob 归调用方所有；如创建 object URL，也由调用方回收。
} finally {
  session.destroy();
}`;

const printableLayerFactoryCode = `import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import CircleStyle from 'ol/style/Circle.js';
import Fill from 'ol/style/Fill.js';
import Stroke from 'ol/style/Stroke.js';
import Style from 'ol/style/Style.js';
import type { PrintPrintableLayerFactory } from '@vrsim/earth-engine-ol';

earth.layers.add({
  kind: 'native',
  id: 'business-native',
  layer: businessNativeLayer,
  ownership: 'external'
});

// applicationFeatureStore.query() 必须返回覆盖目标范围的完整业务快照，不能只复制当前地图缓存。
const printableLayerFactory: PrintPrintableLayerFactory = ({ layerId, plan }) => {
  if (layerId !== 'business-native') return undefined;

  const style = new Style({
    image: new CircleStyle({ radius: 5, fill: new Fill({ color: '#1677ff' }), stroke: new Stroke({ color: '#ffffff', width: 2 }) }),
    fill: new Fill({ color: 'rgba(22, 119, 255, 0.2)' }),
    stroke: new Stroke({ color: '#1677ff', width: 2 })
  });
  const source = new VectorSource({
    features: applicationFeatureStore.query(plan.range.actualExtent).map((feature) => {
      const clone = feature.clone();
      clone.setStyle(style);
      return clone;
    })
  });
  const layer = new VectorLayer({ source });
  let destroyed = false;

  return {
    layer,
    ownership: 'session',
    destroy() {
      if (destroyed) return;
      destroyed = true;
      layer.setSource(null);
      source.clear(true);
    }
  };
};

const session = earth.print.create({
  initialSpec,
  printableLayerFactory
});`;

const anchors = [
  { id: 'overview', label: '职责与适用边界' },
  { id: 'example-print-workflows', label: '五屏 UI 与 headless 输出' },
  { id: 'five-screens', label: '内置五屏流程' },
  { id: 'range-and-scale', label: '范围与比例尺' },
  { id: 'page-layout', label: '纸张、版式与图例' },
  { id: 'output-boundaries', label: 'PNG、可选 PDF 与浏览器打印' },
  { id: 'native-layer-printing', label: '原生 Layer 打印工厂' },
  { id: 'lifecycle', label: 'Validation 与生命周期' },
  { id: 'method-reference', label: '门面与会话方法' },
  { id: 'api', label: '完整 API' }
];

const rangeColumns = [
  { prop: 'source', label: '范围来源', width: 150 },
  { prop: 'fit', label: 'fit', width: 340 },
  { prop: 'fixed', label: 'fixed', width: 420 }
];

const rangeRows = [
  {
    source: 'view（视图范围）',
    fit: '完整容纳当前 View 足迹，按纸面宽高比对称扩展',
    fixed: '以当前 View 中心和 denominator 反算范围；不能完整容纳来源时阻断输出'
  },
  {
    source: 'box（框选）',
    fit: '主框完全跟随指针自由框选；实际打印框按纸面比例对称扩展，不裁切主框内容',
    fixed: '比例尺决定固定框大小；框随指针移动，单击或拖放确定中心，纸张或比例尺改变后围绕中心重算'
  },
  {
    source: 'extent（仅 headless）',
    fit: '公共 API 仍可完整容纳显式 extent 并按需对称扩展；内置五屏不提供该选项',
    fixed: '公共 API 以 extent 中心为中心；来源只用于检查是否裁剪，不覆盖 denominator'
  }
];

const outputColumns = [
  { prop: 'format', label: '输出', width: 150 },
  { prop: 'capability', label: '能力条件', width: 280 },
  { prop: 'boundary', label: '结果与边界', width: 520 }
];

const outputRows = [
  { format: 'PNG', capability: 'capabilities.png 恒为 true', boundary: '库内置生成不透明白底的整页位图；Blob 归调用方所有，Session 不替调用方回收' },
  {
    format: 'PDF（仅 headless）',
    capability: '调用方显式注入 PrintPdfEncoder',
    boundary: '公共 API 保留可选编码能力，但内置五屏和文档操作台不显示导出 PDF 按钮；库绝不伪装成功或退化为 PNG'
  },
  {
    format: 'browser-print',
    capability: '需要 DOM print port 与用户手势',
    boundary: '返回值只表示系统打印对话框是否打开，不表示已经打印，也不保证打印机按自定义纸张或 100% 比例输出'
  }
];

const factoryColumns = [
  { prop: 'contract', label: '契约', width: 300, linkTypes: true },
  { prop: 'shape', label: '关键字段', width: 400, linkTypes: true },
  { prop: 'boundary', label: '边界与所有权', width: 560 }
];

const factoryRows = [
  {
    contract: 'PrintCreateOptions.printableLayerFactory',
    shape: 'PrintPrintableLayerFactory',
    boundary: '仅为已经注册到 Earth、但 Adapter 无法自动隔离投影的 native Layer 建立打印副本；同步返回 undefined 会保留 layer-not-printable 阻断项'
  },
  {
    contract: 'PrintPrintableLayerContext',
    shape: 'sourceLayer、subject、layerId?、plan',
    boundary: 'plan 是当前 revision 的冻结计划；sourceLayer 是活动 Map 资源，只能读取，不能直接返回、搬移或修改'
  },
  {
    contract: 'PrintPrintableLayerOutput',
    shape: '标准具体 layer、ownership、destroy?',
    boundary:
      'factory 输出只作为内部 snapshot clone/freeze 的输入，不直接挂载隐藏 Map；external 输出不由引擎 dispose，session 必须提供幂等 destroy()；内部 clone 始终由 snapshot 清理'
  }
];

const methodColumns = [
  { prop: 'name', label: '方法', width: 220, presentation: 'method' as const },
  { prop: 'params', label: '参数', width: 390, linkTypes: true },
  { prop: 'returns', label: '返回值', width: 250, linkTypes: true },
  { prop: 'desc', label: '说明', width: 430 }
];

const facadeRows = [
  {
    anchor: 'api-facade-create',
    href: '#api-type-print-facade-method-create',
    name: 'create',
    params: 'options?: PrintCreateOptions',
    returns: 'PrintSession',
    desc: '创建不带内置 UI 的 headless 会话；支持 initialSpec、冲突策略、PDF encoder 与 printableLayerFactory'
  },
  {
    anchor: 'api-facade-open',
    href: '#api-type-print-facade-method-open',
    name: 'open',
    params: 'options?: PrintDialogOptions',
    returns: 'PrintDialogHandle',
    desc: '由用户操作打开内置五屏 UI；UI port 不可用时抛出 CapabilityError'
  }
];

const sessionRows = [
  {
    anchor: 'api-session-update',
    href: '#api-type-print-session-method-update',
    name: 'update',
    params: 'spec: PrintSpec',
    returns: 'void',
    desc: '同步、原子提交一份完整 spec；校验失败时保留旧 revision'
  },
  {
    anchor: 'api-session-select-area',
    href: '#api-type-print-session-method-select-area',
    name: 'selectArea',
    params: '—',
    returns: 'Promise<Readonly<PrintResolvedRange>>',
    desc: '解析 view/extent，或进入受交互协调器管理的 box 子会话；extent 同时绑定当前 projection code'
  },
  {
    anchor: 'api-session-generate-legend',
    href: '#api-type-print-session-method-generate-legend',
    name: 'generateLegend',
    params: '—',
    returns: 'Promise<PrintLegendResult>',
    desc: '按最终范围生成自动图例，或重放手动图例'
  },
  {
    anchor: 'api-session-preview',
    href: '#api-type-print-session-method-preview',
    name: 'preview',
    params: 'options?: PrintPreviewOptions',
    returns: 'Promise<PrintPreviewResult>',
    desc: '生成 draft/final 整页预览；两种质量共享范围与版式算法'
  },
  {
    anchor: 'api-session-export',
    href: '#api-type-print-session-method-export',
    name: 'export',
    params: 'options: PrintExportOptions',
    returns: 'Promise<PrintExportResult>',
    desc: '输出 PNG、可选 PDF 或发起浏览器打印；不会隐式销毁会话'
  },
  {
    anchor: 'api-session-cancel',
    href: '#api-type-print-session-method-cancel',
    name: 'cancel',
    params: '—',
    returns: 'void',
    desc: '幂等取消当前会话并释放短期资源'
  },
  {
    anchor: 'api-session-destroy',
    href: '#api-type-print-session-method-destroy',
    name: 'destroy',
    params: '—',
    returns: 'void',
    desc: '幂等销毁会话、框选、隐藏 Map、Canvas、URL 与监听'
  },
  {
    anchor: 'api-session-on',
    href: '#api-type-print-session-method-on',
    name: 'on',
    params: 'type, listener',
    returns: '() => void',
    desc: '订阅状态、spec、范围、预览、校验、输出、取消或错误事件'
  }
];

const dialogRows = [
  {
    anchor: 'api-dialog-focus',
    href: '#api-type-print-dialog-handle-method-focus',
    name: 'focus',
    params: '—',
    returns: 'void',
    desc: '把键盘焦点移回仍打开的内置对话框'
  },
  {
    anchor: 'api-dialog-close',
    href: '#api-type-print-dialog-handle-method-close',
    name: 'close',
    params: '—',
    returns: 'void',
    desc: '关闭 UI 并取消其 Session'
  },
  {
    anchor: 'api-dialog-destroy',
    href: '#api-type-print-dialog-handle-method-destroy',
    name: 'destroy',
    params: '—',
    returns: 'void',
    desc: '幂等释放 UI 和 Session，但不删除调用方提供的 target'
  }
];

const relatedTypes = [
  'PrintFacade',
  'PrintCapabilities',
  'PrintCapabilityLimits',
  'PrintSessionConflictPolicy',
  'PrintCreateOptions',
  'PrintPrintableLayerContext',
  'PrintPrintableLayerFactory',
  'PrintPrintableLayerOutput',
  'PrintDialogOptions',
  'PrintDialogHandle',
  'PrintSession',
  'PrintSessionStatus',
  'PrintSessionEventType',
  'PrintSessionEventMap',
  'PrintSessionEventListener',
  'PrintSpec',
  'PrintExtent',
  'PrintFootprint',
  'PrintRangeSpec',
  'PrintRangeSource',
  'PrintScaleSpec',
  'PrintPaperSize',
  'PrintPaperSpec',
  'PrintPageInsets',
  'PrintLayoutSpec',
  'PrintContentSpec',
  'PrintResourceSpec',
  'PrintPlan',
  'PrintPageRect',
  'PrintResolvedRange',
  'PrintPreviewOptions',
  'PrintPreviewResult',
  'PrintExportOptions',
  'PrintExportResult',
  'PrintArtifact',
  'PrintPdfEncoder',
  'PrintPdfEncodeInput',
  'BrowserPrintResult',
  'PrintLegendSpec',
  'PrintLegendResult',
  'PrintAutoLegendSpec',
  'PrintManualLegendSpec',
  'PrintLegendGroup',
  'PrintLegendItem',
  'PrintLegendFillSpec',
  'PrintLegendStrokeSpec',
  'PrintLegendSymbolSpec',
  'PrintPointLegendSymbol',
  'PrintLineLegendSymbol',
  'PrintPolygonLegendSymbol',
  'PrintIconLegendSymbol',
  'PrintStructuredLegendSymbol',
  'PrintLegendLayoutSpec',
  'PrintValidationReport',
  'PrintValidationIssue',
  'PrintWarning',
  'PrintErrorCode',
  'PrintErrorOptions',
  'PrintError'
] as const;
</script>

<template>
  <div class="doc-page-layout">
    <article class="doc-page">
      <header class="doc-hero">
        <span class="doc-hero__eyebrow">地图服务</span>
        <h1>地图打印（Print）</h1>
        <p>Print 把当前 Earth 的范围、纸张、比例尺、图例和固定版式冻结成可验证的打印计划，并以同一 PrintSession 同时服务内置五屏 UI 与 headless 集成。</p>
      </header>

      <section id="overview" class="doc-prose">
        <h2 class="doc-h2">职责与适用边界</h2>
        <p>
          这项能力属于工具库，因为范围解析、投影局部比例、图层冻结快照、动画帧、自动图例和资源清理都依赖 Earth
          内部一致性。外部系统仍负责业务模板编排、权限、归档、审签和远程打印服务；不要让引擎读取业务 DOM 再猜测这些规则。
        </p>
        <el-alert type="info" :closable="false" show-icon title="两种入口，共用一个状态真源">
          <ApiReference kind="method" to="#api-facade-open">earth.print.open()</ApiReference> 提供内置五屏 UI；
          <ApiReference kind="method" to="#api-facade-create">earth.print.create()</ApiReference> 提供 headless Session。两者使用相同的
          PrintSpec、PrintPlan、validation 和输出实现。
        </el-alert>
      </section>

      <section id="example-print-workflows" class="doc-prose">
        <ExampleBlock title="五屏 UI、框选与 headless 固定比例尺输出" :source="printSource" :snippet="printSnippet" source-lang="vue" snippet-lang="typescript">
          <template #description>
            <p>
              示例不会在挂载时自动打开对话框或导出文件。点击后会真实调用 earth.print.open/create、Session 的范围、图例、预览和 export
              API。内置五屏与示例操作台只提供 PNG 和浏览器打印；PDF 仅保留为调用方可注入的 headless API 能力。浏览器打印 port
              不可用时会明确说明原因，不模拟成功结果。
            </p>
            <p>内置五屏只提供 fit；示例上方的 fixed 场景明确属于无界面调用，用于验证公共 headless 契约。</p>
            <p>
              示例地图使用 Earth 管理的 VectorLayer，因此不需要额外工厂；外部系统接入无法自动投影的 native Layer 时，应按下文配置
              <code>printableLayerFactory</code>，不能只复制当前视图缓存。
            </p>
            <p>
              默认场景使用 A3 纵向纸张，完整放入全部 23 种 <code>ShapeType</code>、圆形符号、两个自包含 SVG 图片 Point、纯色与五种纹理、多描边、
              Decoration、Linework、Text、Callout 和两种 Flag。图片直接来自 Element 的结构化
              <code>IconSymbolSpec</code>，自动图例会复用同一图片与裁剪、染色、缩放、旋转、锚点和透明度参数，不要求再次上传或填写地址。场景共 25 个
              Element；Callout 与两种 Flag 按文字注记目标排除，因此自动图例仍为 22 项。
            </p>
            <p>切换到“nativeStyle 告警边界”可单独验证无法反向解析的运行时样式。</p>
          </template>
          <template #preview><PrintDemo /></template>
        </ExampleBlock>
      </section>

      <section id="five-screens" class="doc-prose">
        <h2 class="doc-h2">内置五屏流程</h2>
        <el-steps direction="vertical" :active="5" finish-status="success">
          <el-step
            title="1. 版式设置"
            description="从常用建议选择或自由手填密级，再填写日期、签发人、主副标题，选择纸张、方向、统一/四边独立边距、低中高及超高 DPI，以及当前视图或地图框选；内置界面统一采用 fit。"
          />
          <el-step
            title="2. 范围选择"
            description="框选使用跟随指针的自由主框并显示纸面比例扩展结果；进入模式即显示黑色遮罩与绘制提示，同投影缩放后仍可继续框选。拖拽时不重复渲染整页，完成后只刷新一次右侧完整纸张预览。"
          />
          <el-step
            title="3. 自动图例"
            description="按最终 PrintPlan 汇总可见 Element；库内结构化 StyleSpec 直接生成对应符号，nativeStyle 等运行时边界才产生无法自动解析的 warning。"
          />
          <el-step
            title="4. 手动图例"
            description="按组折叠编辑，支持改名、排序、显隐、颜色选择器和四角位置；自动来源只保留一个显隐入口，结构化符号可在自定义后切回跟随 Element 样式。"
          />
          <el-step
            title="5. 最终预览与导出"
            description="集中展示阻断项与 warning，在适应窗口和 100% 查看之间切换；底部固定提供返回图例、刷新、导出PNG和打印。PDF 不进入内置界面。"
          />
        </el-steps>
        <p>
          五个页面的操作区都固定在左侧面板底部，表单内容单独滚动；手动图例修改任意值时会保持当前滚动位置。左侧输入区与右侧预览区默认按 40% / 60%
          分配，可用鼠标拖动或键盘调节分隔条，并分别在 420px 与 360px
          的最小宽度处停止；窄屏自动改为上下布局，恢复桌面宽度后沿用此前比例。适合窗口模式的纸张会随预览区宽高等比缩放，100%
          模式则保持真实输出像素。框选步骤采用全宽平面控制区与底部操作区，中间区域透传地图指针；黑色半透明遮罩和跟随鼠标的 Draw Tooltip
          会明确当前模式，地图缩放控件与滚轮保持可用，同投影缩放不会取消框选。拖拽期间只更新选框、遮罩和 Tooltip，不捕获隐藏地图或合成整页
          Canvas；松开指针后才按最终范围生成一次草稿预览。窄屏会隐藏纸张预览且不提供展开开关，把可用空间留给活动地图。
        </p>
      </section>

      <section id="range-and-scale" class="doc-prose">
        <h2 class="doc-h2">范围与比例尺</h2>
        <ApiTable :columns="rangeColumns" :rows="rangeRows" />
        <el-alert class="doc-prose__alert" type="warning" :closable="false" show-icon title="固定比例尺仅属于 headless，且是中心局部比例">
          内置五屏只提供 fit。headless extent 和框选坐标使用当前 View 投影；固定比例尺只保证输出中心附近的局部比例。DPI
          只改变位图采样密度，不改变地理范围。无法获得有效局部比例或真北方向时会阻断，而不是假定“一投影单位等于一米”。
        </el-alert>
        <el-alert class="doc-prose__alert" type="info" :closable="false" show-icon title="显式 extent 绑定 projection code">
          显式 extent 只属于 headless PrintSpec；它在完整 spec 提交并确认范围时绑定当前 View projection。同一 projection code 下的 View
          变化可以重新规划；projection code 改变后，旧范围、图例、预览和输出全部以
          <code>range-unresolved</code> 阻断失效，调用方必须在新投影下重新提交或明确确认并再次调用
          <code>selectArea()</code>。引擎不会把同一组数值静默重解释到新投影。
        </el-alert>
        <h3 class="doc-h3">headless extent 与自定义纸张</h3>
        <p>内置五屏不显示“指定范围”，需要显式坐标的外部系统应在 headless Session 中提交完整 PrintSpec，并自行管理产物与会话生命周期。</p>
        <CodeBlock :code="headlessExtentCode" lang="ts" />
      </section>

      <section id="page-layout" class="doc-prose">
        <h2 class="doc-h2">纸张、固定版式与图例</h2>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="纸张"
            >内置 A4、A3，也接受 widthMm × heightMm 自定义纸张。统一边距模式只显示一个输入，四边独立模式只显示上、右、下、左；DPI 提供低 96、中 150、高
            300、超高 600 四档，最终值都写入 PrintSpec。</el-descriptions-item
          >
          <el-descriptions-item label="页眉"
            >左侧 classification
            支持常用密级建议与自由手填；右侧固定“日期：”与“签发人：”两个紧凑槽位并整体右对齐，任一空值都不改变另一项位置。</el-descriptions-item
          >
          <el-descriptions-item label="标题"
            >主标题与副标题居中、各占固定单行，并与地图双线框保留独立物理间距；溢出是阻断问题，不偷偷缩小、换行或裁切。</el-descriptions-item
          >
          <el-descriptions-item label="地图框"
            >页面为不透明白底，地图采用固定外粗内细双线框：内细线的内缘严格等于 mapFrame
            边界，外粗线位于其外，因此两条线都不覆盖地图内容；临时交互、控件、Tooltip、ContextMenu 和 DOM Overlay 默认排除。</el-descriptions-item
          >
          <el-descriptions-item label="图例"
            >图例始终位于地图内部，可在左上、右上、左下、右下四个位置中选择，默认左下。最终范围内的库内结构化 StyleSpec
            会按点、线、面、图片和组合符号的规范样例重新绘制：PatternFill、多描边、Decoration、Linework，以及图片的雪碧裁剪、染色、缩放、旋转、锚点和透明度都不需要用户重复配置。
            顶层 Text 和 <code>linework.inlineText</code> 仍完整出现在地图与打印成品中，但会从图例样式快照中移除；只要所属 Element
            还有可见的基础符号、描边、填充或非文字 Linework，其基础几何符号仍照常进入图例。Callout 与两种 Flag 同样保留在地图与打印成品中，但这些文字注记
            Element 不参与自动图例。只有 nativeStyle、任意 StyleFunction 或依赖外部运行时闭包的样式无法可靠反向恢复，才按 Layer 聚合为占位项并要求确认。内置第 3
            屏默认保留完整命中计数；headless 显式设置 <code>showCounts: false</code> 时不生成
            count。纸张预览和最终成品不重复显示单目标的“（1）”，合并条目仍显示数量。手动列表支持按组折叠，自动来源以复选框控制显隐，不重复提供“从输出隐藏”按钮；结构化符号改为自定义后仍可切回跟随
            Element 样式。颜色字段同时提供颜色选择器和文本输入，以保留透明色等完整表达。</el-descriptions-item
          >
          <el-descriptions-item label="页脚"
            >左侧图形比例尺与 1∶N，右侧指北针；两者使用同一冻结 plan，并通过地图与页脚间距与双线框分开，不紧贴或侵入地图框。</el-descriptions-item
          >
        </el-descriptions>
      </section>

      <section id="output-boundaries" class="doc-prose">
        <h2 class="doc-h2">PNG、可选 PDF 与浏览器打印</h2>
        <ApiTable :columns="outputColumns" :rows="outputRows" />
        <el-alert class="doc-prose__alert" type="warning" :closable="false" show-icon title="浏览器打印不是制图输出承诺">
          浏览器和打印机驱动仍可能缩放页面。内置 UI 会提醒用户选择“实际大小 / 100%”并关闭浏览器页眉页脚；需要可审计的物理尺寸时，优先输出 PNG。外部系统确有 PDF
          归档需求时，可通过 headless Session 注入受控 encoder，内置界面不承担该入口。
        </el-alert>
      </section>

      <section id="native-layer-printing" class="doc-prose">
        <h2 class="doc-h2">原生 Layer 的打印工厂</h2>
        <p>
          标准具体 TileLayer、ImageLayer（含 ImageWMS）和 Earth 管理的 VectorLayer 可通过公开 OpenLayers API 建立隔离打印投影；自定义 Layer
          子类即使继承这些类型也必须走 factory。外部/native VectorSource 无法证明自定义 loader 已完整覆盖目标范围，即使当前已有部分 Feature 也会保留
          <code>layer-not-printable</code> 阻断；无法识别的 Layer 也不会被静默忽略。
        </p>
        <ApiTable :columns="factoryColumns" :rows="factoryRows" />
        <el-alert class="doc-prose__alert" type="warning" :closable="false" show-icon title="先注册，再提供隔离副本">
          factory 只处理通过 <code>earth.layers.add({ kind: 'native', ... })</code> 注册的 Layer。直接塞进活动 Map、未进入 Engine Layer registry 的 Layer
          仍会阻断；factory 也不得返回活动 Layer 本身或其任一子 Layer。
        </el-alert>
        <p>
          factory 必须把自定义来源转换为标准具体 LayerGroup、VectorLayer、TileLayer 或 ImageLayer。引擎会在挂载隐藏 Map 前立即投影并冻结成内部 snapshot
          clone；下例的 Vector Feature 与动态 Style 因而冻结在当前 revision。原始 output Layer 不会被引擎直接 dispose；若返回
          <code>ownership: 'external'</code> 且 Tile/Image Source 被内部 clone 只读共享，调用方须让它在整个 snapshot 生命周期保持稳定并自行清理。返回
          <code>ownership: 'session'</code> 时必须提供 <code>destroy()</code>，Session 会在完成、失败、取消、替换或销毁路径幂等调用。
        </p>
        <el-alert class="doc-prose__alert" type="warning" :closable="false" show-icon title="native Vector 样式必须可以隔离冻结">
          factory/native Vector 的任意 OpenLayers Icon、自定义 ImageStyle、CanvasGradient 或 CanvasPattern 都会以 <code>layer-not-printable</code>
          阻断，因为 OpenLayers 全局 image cache 或 Canvas 对象会共享不可冻结的 img/src 状态。Earth 管理图层中由结构化 StyleSpec 生成的 IconSymbolSpec（含
          color）与 PatternFillSpec 不走这条 native 反向冻结路径，仍完整支持。
        </el-alert>
        <CodeBlock :code="printableLayerFactoryCode" lang="ts" />
      </section>

      <section id="lifecycle" class="doc-prose">
        <h2 class="doc-h2">Validation、资源与生命周期</h2>
        <p>最终渲染会冻结 Layer、Element、动画当前帧和资源 revision。跨域图片、瓦片、图标或字体失败会产生明确错误；不会返回空 Blob，也不会静默漏图。</p>
        <el-alert class="doc-prose__alert" type="info" :closable="false" show-icon title="Warning 确认语义">
          内置 UI 会要求用户针对当前 revision 勾选确认，revision 变化后必须重新确认。headless 调用方显式调用 export() 即表示确认当前 warning；产物仍完整保留
          warning，便于归档和审计。
        </el-alert>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="阻断 issue"
            >range-unresolved、fixed-scale-crops-source、north-direction-unavailable、layout-text-overflow、legend-overflow、layer-not-printable、resource-not-ready、pixel-budget-exceeded。</el-descriptions-item
          >
          <el-descriptions-item label="Warning"
            >scale-valid-at-center、unknown-dynamic-style、legend-source-added/missing/changed、animations-excluded、printer-scaling-not-guaranteed。</el-descriptions-item
          >
          <el-descriptions-item label="异步 PrintError"
            >cancelled、resource-timeout、resource-load-failed、cors-tainted-canvas、render-failed、png-encode-failed、pdf-encode-failed、print-window-blocked；失败
            Promise 不会 resolve 空 Blob。</el-descriptions-item
          >
          <el-descriptions-item label="Session 所有权"
            >每个 Earth 同时只有一个活动 PrintSession。默认 replace 会先取消旧会话；需要保护旧会话时使用 reject。</el-descriptions-item
          >
          <el-descriptions-item label="Blob 所有权">preview/export 返回的 Blob 归调用方；调用方创建的 object URL 也由调用方 revoke。</el-descriptions-item>
          <el-descriptions-item label="factory 所有权"
            >factory output 不直接挂载隐藏 Map。external 输出不由引擎 dispose；只有 ownership 为 session 的输出会由 Session 调用其 destroy()；内部 snapshot
            clone 始终由 Session 清理。两种情况都不能复用活动 Map 的 Layer。</el-descriptions-item
          >
          <el-descriptions-item label="target 所有权"
            >PrintDialogHandle 只删除自己创建的后代节点，不删除 target、不清空调用方内容，也不清理调用方监听。</el-descriptions-item
          >
          <el-descriptions-item label="显式清理"
            >完成全部输出后调用 session.destroy() 或 dialog.destroy()；Earth.destroy() 仍是最终兜底，并会取消未完成任务。</el-descriptions-item
          >
        </el-descriptions>
      </section>

      <section id="method-reference" class="doc-prose">
        <h2 class="doc-h2">门面、会话与对话框方法</h2>
        <h3 class="doc-h3">PrintFacade</h3>
        <ApiTable :columns="methodColumns" :rows="facadeRows" />
        <h3 class="doc-h3">PrintSession</h3>
        <ApiTable :columns="methodColumns" :rows="sessionRows" />
        <h3 class="doc-h3">PrintDialogHandle</h3>
        <ApiTable :columns="methodColumns" :rows="dialogRows" />
      </section>

      <PublicApiSection
        :type-names="relatedTypes"
        title="Print 完整 API"
        description="这里集中列出 PrintFacade、五屏句柄、headless Session、范围与纸张、图例、计划、结果、capabilities、validation 和错误类型。"
      />
    </article>

    <aside class="doc-page-layout__aside"><PageAnchor title="地图打印（Print）" :items="anchors" /></aside>
  </div>
</template>
