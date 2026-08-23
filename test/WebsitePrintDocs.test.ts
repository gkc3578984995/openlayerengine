import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { shapeTypes } from '../src/core/shape/types.js';
import {
  createPrintElementExamples,
  PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES,
  PRINT_AUTOMATIC_LEGEND_ITEM_COUNT,
  PRINT_IMAGE_ELEMENT_COUNT,
  PRINT_SPRITE_ICON_SOURCE,
  PRINT_STRUCTURED_ELEMENT_COUNT
} from '../website/src/config/printElementExamples';

const read = async (path: string): Promise<string> => (await readFile(path, 'utf8')).replace(/\r\n?/gu, '\n');

describe('website Print documentation', () => {
  it('assigns every package-root Print symbol to the canonical Print page', async () => {
    const [index, modules, view] = await Promise.all([
      read('src/index.ts'),
      read('website/src/config/apiModules.ts'),
      read('website/src/views/services/PrintView.vue')
    ]);
    const names = (source: string) => [...new Set([...source.matchAll(/\bPrint[A-Za-z0-9]+\b/gu)].map((match) => match[0]))].sort();
    const printModule = modules.match(/id: 'services-print'[\s\S]*?runtimeNames: \[\]/u)?.[0] ?? '';
    const relatedTypes = view.match(/const relatedTypes = \[[\s\S]*?\] as const/u)?.[0] ?? '';

    expect(names(printModule)).toEqual(names(index));
    expect(names(relatedTypes)).toEqual(names(index));
  });

  it('publishes one canonical same-source Print page with the approved five-screen workflow', async () => {
    const [view, demo, earthView] = await Promise.all([
      read('website/src/views/services/PrintView.vue'),
      read('website/src/examples/services/PrintDemo.vue'),
      read('website/src/views/EarthInstanceView.vue')
    ]);

    expect(view).toContain("import PrintDemo from '../../examples/services/PrintDemo.vue'");
    expect(view).toContain("import printSource from '../../examples/services/PrintDemo.vue?raw'");
    expect(view).toContain("extractExampleSnippet(printSource, 'print-workflows')");
    expect(view).toContain('<template #preview><PrintDemo /></template>');
    expect(demo).toContain('// #region print-workflows');
    expect(demo).toContain('// #endregion print-workflows');
    expect(earthView).toContain("name: 'print'");
    expect(earthView).toContain("type: 'PrintFacade'");

    for (const screen of ['1. 版式设置', '2. 范围选择', '3. 自动图例', '4. 手动图例', '5. 最终预览与导出']) {
      expect(view).toContain(screen);
    }
    expect(view).toContain('再填写日期、签发人');
    expect(view).toContain('内置界面统一采用 fit');
    expect(view).toMatch(/低 96、中 150、高\s+300、超高 600 四档，最终值都写入 PrintSpec/u);
    expect(view).toContain('统一边距模式只显示一个输入');
    expect(view).toContain('四边独立模式只显示上、右、下、左');
    expect(view).toContain('底部固定提供返回图例、刷新、导出PNG和打印');
    expect(view).toContain('不重复提供“从输出隐藏”按钮');
    expect(view).toContain('切回跟随 Element');
    expect(view).toContain('拖拽期间只更新选框、遮罩和 Tooltip');
    expect(view).toContain('松开指针后才按最终范围生成一次草稿预览');
    expect(view).toContain('场景共 25 个');
    expect(view).toContain('自动图例仍为 22 项');
  });

  it('runs the public open and headless APIs only after an explicit user action', async () => {
    const demo = await read('website/src/examples/services/PrintDemo.vue');

    for (const call of [
      'earth.print.open({',
      'earth.print.create({',
      'session.update(',
      'session.selectArea()',
      'session.generateLegend()',
      "session.preview({ quality: 'final' })",
      "session.export({ format: 'png' })",
      "session.export({ format: 'browser-print'",
      'session.on(',
      'sessionRef.value?.cancel()',
      'dialogRef.value?.focus()',
      'dialogRef.value?.close()',
      'dialog.destroy()',
      'session?.destroy()',
      'earthRef.value?.destroy()'
    ]) {
      expect(demo, call).toContain(call);
    }

    const mountedBody = demo.match(/onMounted\(\(\) => \{([\s\S]*?)\n\}\);/u)?.[1] ?? '';
    expect(mountedBody).not.toContain('earth.print.open(');
    expect(mountedBody).not.toContain('earth.print.create(');
    expect(mountedBody).not.toContain('.export(');
  });

  it('keeps the default print catalog exhaustive, structured, and self-contained', () => {
    const examples = createPrintElementExamples([0, 0]);
    const shapes = examples.filter((example) => example.role === 'shape');
    const images = examples.filter((example) => example.role === 'image');
    const excluded = new Set(PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES);
    const automaticLegendExamples = examples.filter(
      (example) => !excluded.has(example.shapeType as (typeof PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES)[number])
    );

    expect(examples).toHaveLength(PRINT_STRUCTURED_ELEMENT_COUNT);
    expect(PRINT_STRUCTURED_ELEMENT_COUNT).toBe(25);
    expect(shapeTypes).toHaveLength(23);
    expect(shapes.map((example) => example.shapeType)).toEqual(shapeTypes);
    expect(images).toHaveLength(PRINT_IMAGE_ELEMENT_COUNT);
    expect(automaticLegendExamples).toHaveLength(PRINT_AUTOMATIC_LEGEND_ITEM_COUNT);
    expect(PRINT_AUTOMATIC_LEGEND_ITEM_COUNT).toBe(22);
    for (const type of PRINT_AUTOMATIC_LEGEND_EXCLUDED_SHAPE_TYPES) expect(examples.filter((example) => example.shapeType === type)).toHaveLength(1);
    expect(PRINT_SPRITE_ICON_SOURCE).toMatch(/^data:image\/svg\+xml,/u);
    for (const image of images) {
      expect(image.style.symbol?.type).toBe('icon');
      if (image.style.symbol?.type === 'icon') expect(image.style.symbol.src).toMatch(/^data:image\/svg\+xml,/u);
    }

    const styles = examples.map((example) => example.style);
    expect(styles.some((style) => style.symbol?.type === 'circle')).toBe(true);
    expect(styles.some((style) => style.symbol?.type === 'icon')).toBe(true);
    expect(styles.some((style) => style.fill?.type === 'pattern')).toBe(true);
    expect(styles.some((style) => (style.strokes?.length ?? 0) > 1)).toBe(true);
    expect(styles.some((style) => (style.decorations?.length ?? 0) > 0)).toBe(true);
    expect(styles.some((style) => style.linework?.inlineText !== undefined)).toBe(true);
    expect(styles.some((style) => style.linework?.caps?.start !== undefined && style.linework.caps.end !== undefined)).toBe(true);
    expect(
      styles.some((style) => (style.linework?.tracks.length ?? 0) > 1 && style.linework?.casing !== undefined && (style.linework.decorations?.length ?? 0) > 0)
    ).toBe(true);
    expect(styles.some((style) => style.text !== undefined)).toBe(true);
    expect(styles.some((style) => style.callout !== undefined)).toBe(true);
    expect(styles.filter((style) => style.flag !== undefined)).toHaveLength(2);
    for (const type of ['rectangle-flag', 'triangle-flag'] as const) {
      const flag = examples.find((example) => example.shapeType === type);
      expect(flag?.style.flag).toEqual({ sizeMode: 'screen' });
      expect(flag?.style.text?.text).toBeTruthy();
      expect(flag?.style.linework).toBeUndefined();
    }
    expect(styles.some((style) => style.zIndex !== undefined)).toBe(true);

    const patterns = new Set(
      styles
        .flatMap((style) => [style.fill, style.symbol?.type === 'circle' ? style.symbol.fill : undefined, style.text?.backgroundFill])
        .filter((fill) => fill?.type === 'pattern')
        .map((fill) => fill.pattern)
    );
    expect([...patterns].sort()).toEqual(['cross', 'diagonal', 'dot', 'horizontal', 'vertical']);
    const arrowPlacements = new Set(styles.flatMap((style) => style.decorations?.map((decoration) => decoration.placement) ?? []));
    expect([...arrowPlacements].sort()).toEqual(['each-segment', 'end', 'repeat', 'start']);
    expect(images.at(-1)?.style.symbol).toMatchObject({ type: 'icon', offset: [48, 0], scale: [0.92, 0.86], rotation: 7, opacity: 0.94 });
  });

  it('keeps the runnable UI focused on view and box while documenting headless extent and optional PDF boundaries', async () => {
    const [view, demo, catalog] = await Promise.all([
      read('website/src/views/services/PrintView.vue'),
      read('website/src/examples/services/PrintDemo.vue'),
      read('website/src/config/printElementExamples.ts')
    ]);

    expect(demo).toContain("source: { mode: 'view' }, scale: { mode: 'fit' }");
    expect(demo).toContain("source: { mode: 'box' }, scale: { mode: 'fixed', denominator: denominator.value }");
    expect(demo).not.toContain("value: 'extent-fit'");
    expect(demo).not.toContain('导出 PDF</el-button>');
    expect(demo).not.toContain("session.export({ format: 'pdf' })");
    expect(demo).toContain("paper: { size: 'A3', orientation: 'portrait'");
    expect(demo).toContain("paper: { size: 'A3', orientation: 'portrait'");
    expect(demo).toContain("legend: { mode: 'auto', showCounts: true }");
    expect(view).toContain('纸张预览和最终成品不重复显示单目标的“（1）”');
    expect(demo).toContain("mode: 'manual'");
    expect(demo).toContain('（人工确认）');
    expect(catalog).toContain("polygon: 'diagonal'");
    expect(catalog).toContain('PRINT_SPRITE_ICON_SOURCE');
    expect(view).toContain('unknown-dynamic-style');
    expect(view).toContain('外部/native VectorSource');
    expect(view).toContain('layer-not-printable');
    expect(view).toContain('extent（仅 headless）');
    expect(view).toContain('显式 extent 绑定 projection code');
    expect(view).toContain('同一组数值静默重解释到新投影');
    expect(view).toContain('内置五屏不提供该选项');
    expect(view).toContain('内置五屏只提供 fit');
    expect(view).toContain("source: { mode: 'extent', extent:");
    expect(view).toContain('headless extent 与自定义纸张');
    expect(view).toContain('size: { widthMm: 320, heightMm: 180 }');
    expect(view).toContain('session.destroy();');
    expect(view).toContain('内置五屏和文档操作台不显示导出 PDF 按钮');

    expect(demo).toContain('if (!earth.print.capabilities.browserPrint)');
    expect(demo).toContain('没有伪造成功状态');
    expect(view).toContain('绝不伪装成功或退化为 PNG');
    expect(view).toContain('不表示已经打印');
  });

  it('documents the printable native Layer factory and its explicit ownership handle', async () => {
    const [index, modules, view, design] = await Promise.all([
      read('src/index.ts'),
      read('website/src/config/apiModules.ts'),
      read('website/src/views/services/PrintView.vue'),
      read('docs/superpowers/specs/2026-07-23-v2-map-printing-design.md')
    ]);

    for (const typeName of ['PrintPrintableLayerContext', 'PrintPrintableLayerFactory', 'PrintPrintableLayerOutput']) {
      expect(index).toContain(typeName);
      expect(modules).toContain(`'${typeName}'`);
      expect(view).toContain(`'${typeName}'`);
      expect(design).toContain(typeName);
    }

    expect(view).toContain('PrintCreateOptions.printableLayerFactory');
    expect(view).toContain("earth.layers.add({\n  kind: 'native'");
    expect(view).toContain('applicationFeatureStore.query(plan.range.actualExtent)');
    expect(view).toContain("ownership: 'session'");
    expect(view).toContain('layer.setSource(null)');
    expect(view).toContain("<code>ownership: 'external'</code>");
    expect(view).toContain('factory 输出只作为内部 snapshot clone/freeze 的输入');
    expect(view).toContain('external 输出不由引擎 dispose');
    expect(view).toContain('内部 snapshot clone');
    expect(view).toContain('Tile/Image Source 被内部 clone');
    expect(view).toContain('整个 snapshot 生命周期保持稳定');
    expect(view).toContain('factory 也不得返回活动 Layer 本身或其任一子 Layer');
    expect(view).toContain('子类即使继承这些类型也必须走 factory');
    expect(view).toContain('native Vector 样式必须可以隔离冻结');
    expect(view).toContain('OpenLayers Icon、自定义 ImageStyle、CanvasGradient 或 CanvasPattern');
    expect(view).toMatch(/IconSymbolSpec（含\s+color）与 PatternFillSpec/u);
    expect(view).toContain('PatternFillSpec');
    expect(view).toContain('new CircleStyle({');
    expect(view).toContain('new Stroke({');
    expect(view).toContain('new Fill({');
    expect(design).toContain('readonly printableLayerFactory?: PrintPrintableLayerFactory;');
    expect(design).toContain("ownership: 'external'");
    expect(design).toContain("ownership: 'session'");
    expect(design).toContain('显式 extent 在完整 PrintSpec 提交并成功确认范围时绑定当前 View 的 projection code');
  });

  it('documents and visualizes the fixed page composition and explicit cleanup', async () => {
    const [view, demo, styles] = await Promise.all([
      read('website/src/views/services/PrintView.vue'),
      read('website/src/examples/services/PrintDemo.vue'),
      read('website/src/assets/styles/index.scss')
    ]);

    for (const label of [
      '内部资料',
      '2026-07-27',
      '城市运行中心',
      '内置图形与样式总览',
      '23 种 ShapeType 与图片符号',
      '图例',
      '23 种 ShapeType 全部可见',
      '两个自包含图片 Point',
      '纯色与五种 PatternFill',
      '多描边、Decoration 与 Linework',
      '自动图例 {{ PRINT_AUTOMATIC_LEGEND_ITEM_COUNT }} 项（Callout 与两种 Flag 不入图例）',
      '1∶500,000',
      'N ↑'
    ]) {
      expect(demo).toContain(label);
    }
    expect(demo).toContain('class="print-demo__paper-map"');
    expect(demo).toContain('border: 3px solid var(--print-proof-ink);');
    expect(demo).toContain('outline: 1px solid var(--print-proof-ink);');
    expect(view).toContain('外粗内细双线框');
    expect(view).toContain('内细线的内缘严格等于 mapFrame');
    expect(view).toContain('外粗线位于其外');
    expect(view).toContain('右侧固定“日期：”与“签发人：”两个紧凑槽位并整体右对齐');
    expect(view).toContain('常用密级建议与自由手填');
    expect(view).toContain('与地图双线框保留独立物理间距');
    expect(view).toContain('左上、右上、左下、右下四个位置');
    expect(view).toContain('手动列表支持按组折叠');
    expect(view).toContain('颜色选择器和文本输入');
    expect(view).toContain('左侧图形比例尺与 1∶N，右侧指北针');
    expect(view).toContain('与双线框分开，不紧贴或侵入地图框');
    expect(view).toMatch(/默认按\s+40% \/ 60%\s+分配/u);
    expect(view).toContain('五个页面的操作区都固定在左侧面板底部');
    expect(view).toContain('手动图例修改任意值时会保持当前滚动位置');
    expect(view).toMatch(/分别在 420px 与 360px\s+的最小宽度处停止/u);
    expect(view).toContain('恢复桌面宽度后沿用此前比例');
    expect(view).toContain('适合窗口模式的纸张会随预览区宽高等比缩放');
    expect(view).toContain('框选步骤采用全宽平面控制区与底部操作区');
    expect(view).toContain('黑色半透明遮罩和跟随鼠标的 Draw');
    expect(view).toContain('同投影缩放不会取消框选');
    expect(view).toContain('窄屏会隐藏纸张预览且不提供展开开关');

    for (const variable of ['--print-proof-desk', '--print-proof-page', '--print-proof-ink', '--print-proof-map', '--print-proof-legend']) {
      expect(styles.match(new RegExp(`${variable}:`, 'gu'))?.length, variable).toBe(2);
    }
    expect(styles).toContain('html.dark {');
    expect(demo).toContain('@container (max-width: 760px)');
    expect(demo).toContain('@media (max-width: 560px)');
    expect(demo).toContain('URL.revokeObjectURL(outputUrl.value)');
    expect(demo).toContain('onBeforeUnmount');
  });
});
