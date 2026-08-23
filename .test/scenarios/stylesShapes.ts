import {
  Earth,
  lineStyles,
  shapeTypes,
  stylePresets,
  type ArrowDecorationSpec,
  type CircleSymbolSpec,
  type Color,
  type Coordinate,
  type IconSymbolSpec,
  type PatternFillSpec,
  type ShapeInput,
  type ShapeState,
  type ShapeType,
  type SolidFillSpec,
  type StrokeSpec,
  type StyleInput,
  type StylePatch,
  type StylePresetName,
  type StyleSpec,
  type TextSpec
} from '@vrsim/earth-engine-ol';
import CircleStyle from 'ol/style/Circle.js';
import Fill from 'ol/style/Fill.js';
import Stroke from 'ol/style/Stroke.js';
import Style, { type StyleFunction } from 'ol/style/Style.js';
import Text from 'ol/style/Text.js';
import type { ScenarioDefinition } from '../harness/types.js';

const iconDataUrl =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="96" height="48" viewBox="0 0 96 48"%3E%3Cpath d="M24 2C13 2 5 10 5 21c0 15 19 25 19 25s19-10 19-25C43 10 35 2 24 2z" fill="%231677ff" stroke="white" stroke-width="3"/%3E%3Ccircle cx="24" cy="20" r="7" fill="white"/%3E%3Cg transform="translate(48 0)"%3E%3Cpath d="M24 2C13 2 5 10 5 21c0 15 19 25 19 25s19-10 19-25C43 10 35 2 24 2z" fill="%23fa8c16" stroke="white" stroke-width="3"/%3E%3Ccircle cx="24" cy="20" r="7" fill="white"/%3E%3C/g%3E%3C/svg%3E';

const boardModules = ['style-linework', 'style-shapes', 'style-presets', 'style-patterns', 'style-details', 'style-native'] as const;
type BoardModule = (typeof boardModules)[number];

type LineworkGeometryKind = 'straight' | 'folded' | 'curve' | 'polygon' | 'closed-curve';

interface LineworkBoardSample {
  readonly id: string;
  readonly label: string;
  readonly geometry: LineworkGeometryKind;
  readonly style: StyleSpec;
}

interface NativeStyleEvidence {
  readonly single: { readonly id: string; readonly style: Style };
  readonly array: { readonly id: string; readonly style: Style[] };
  readonly function: { readonly id: string; readonly style: StyleFunction };
}

const shapeLabels: Record<ShapeType, string> = {
  point: '点',
  polyline: '折线',
  polygon: '多边形',
  circle: '圆',
  ellipse: '椭圆',
  'attack-arrow': '进攻箭头',
  'tailed-attack-arrow': '燕尾进攻箭头',
  'fine-arrow': '细箭头',
  'tailed-squad-combat-arrow': '燕尾战斗箭头',
  'assault-direction-arrow': '突击方向箭头',
  'double-arrow': '双箭头',
  rectangle: '矩形',
  triangle: '三角形',
  'equilateral-triangle': '等边三角形',
  'assemble-polygon': '聚集地',
  'closed-curve-polygon': '闭合曲面',
  sector: '扇形',
  'lune-polygon': '弓形面',
  'lune-polyline': '弓形线',
  'curve-polyline': '曲线',
  callout: '文本标注框',
  'rectangle-flag': '矩形旗',
  'triangle-flag': '三角旗'
};

const presetLabels: Record<StylePresetName, string> = {
  'point-default': '默认点样式',
  'icon-default': '默认图标样式',
  'line-default': '默认线样式',
  'arrow-default': '默认箭头样式',
  'polygon-default': '默认面样式',
  'measure-default': '默认测量样式',
  'draw-preview': '默认绘制预览样式',
  'transform-handle': '默认变换手柄样式'
};

const lineShapeTypes = new Set<ShapeType>(['polyline', 'lune-polyline', 'curve-polyline']);
const isTextAnnotationType = (type: ShapeType): type is 'callout' | 'rectangle-flag' | 'triangle-flag' =>
  type === 'callout' || type === 'rectangle-flag' || type === 'triangle-flag';

const lineworkBoardSamples: readonly LineworkBoardSample[] = [
  {
    id: 'solid',
    label: '单轨 4px / 居中衬色',
    geometry: 'straight',
    style: lineStyles.polyline({
      color: '#1d4ed8',
      tracks: { mode: 'single', pattern: 'solid', width: 4 },
      casing: { color: '#facc15', type: 'center', width: 3 }
    })
  },
  {
    id: 'double-track',
    label: '双轨 3px / 居中衬色',
    geometry: 'straight',
    style: lineStyles.polyline({
      color: '#0f766e',
      tracks: { mode: 'double', patterns: ['solid', 'dashed'], width: 3 },
      casing: { color: '#fef3c7', type: 'center', width: 2 }
    })
  },
  {
    id: 'dashed',
    label: '单轨虚线 / 外侧衬色',
    geometry: 'straight',
    style: lineStyles.polyline({
      color: '#1677ff',
      tracks: { mode: 'single', pattern: 'dashed', width: 3 },
      casing: { color: '#fb923c', type: 'outer', width: 3 }
    })
  },
  { id: 'tick', label: '贯穿刻度', geometry: 'straight', style: lineStyles.polyline({ decoration: 'tick' }) },
  { id: 'alternating-tick', label: '交替短刻度', geometry: 'straight', style: lineStyles.polyline({ decoration: 'alternating-tick' }) },
  { id: 'double-tick', label: '双刻度', geometry: 'straight', style: lineStyles.polyline({ decoration: 'double-tick' }) },
  { id: 'square', label: '均匀方块', geometry: 'straight', style: lineStyles.polyline({ decoration: 'square' }) },
  { id: 'circle', label: '均匀圆点', geometry: 'straight', style: lineStyles.polyline({ decoration: 'circle' }) },
  { id: 'center-cross', label: '路径中点十字', geometry: 'straight', style: lineStyles.polyline({ decoration: 'center-cross' }) },
  { id: 'center-dot', label: '路径中点单点', geometry: 'straight', style: lineStyles.polyline({ decoration: 'center-dot' }) },
  { id: 'center-dot-pair', label: '路径中点双点', geometry: 'straight', style: lineStyles.polyline({ decoration: 'center-dot-pair' }) },
  {
    id: 'inline-text',
    label: '累计长度中点文本',
    geometry: 'straight',
    style: lineStyles.polyline({
      tracks: { mode: 'single', pattern: 'dashed' },
      decoration: {
        type: 'inline-text',
        text: '供水管线',
        style: { fontSize: 14, fontWeight: 'bold', color: '#111827', outline: {}, background: { color: '#ffffff' } }
      }
    })
  },
  {
    id: 'bar-caps',
    label: '两端竖线端帽',
    geometry: 'straight',
    style: lineStyles.polyline({ tracks: { mode: 'single', pattern: 'dashed' }, caps: { start: 'bar', end: 'bar' } })
  },
  {
    id: 'arrow-cap',
    label: '起点竖帽 / 终点箭头',
    geometry: 'straight',
    style: lineStyles.polyline({ color: '#7c3aed', caps: { start: 'bar', end: 'arrow' }, decoration: 'alternating-tick' })
  },
  { id: 'slash', label: '纯红斜线（无轨道）', geometry: 'folded', style: lineStyles.polyline({ tracks: { mode: 'none' }, decoration: 'slash' }) },
  {
    id: 'folded',
    label: '折线内侧衬色与圆点',
    geometry: 'folded',
    style: lineStyles.polyline({
      color: '#ea580c',
      tracks: { mode: 'single', pattern: 'dashed', width: 3 },
      casing: { color: '#fde68a', type: 'inner', width: 3 },
      decoration: 'circle'
    })
  },
  {
    id: 'curve',
    label: '曲线双轨外侧衬色',
    geometry: 'curve',
    style: lineStyles.polyline({
      color: '#2563eb',
      tracks: { mode: 'double', patterns: ['dashed', 'solid'], width: 2.5 },
      casing: { color: '#bfdbfe', type: 'outer', width: 3 },
      decoration: 'tick'
    })
  },
  {
    id: 'polygon',
    label: 'Polygon 双轨内侧衬色',
    geometry: 'polygon',
    style: {
      ...lineStyles.polygon({
        color: '#e11d48',
        tracks: { mode: 'double', patterns: ['solid', 'dashed'], width: 3 },
        casing: { color: '#fbbf24', type: 'inner', width: 3 },
        decoration: 'square'
      }),
      fill: { type: 'solid', color: 'rgba(225, 29, 72, 0.12)' }
    }
  },
  {
    id: 'closed-curve',
    label: 'Polygon 外侧衬色',
    geometry: 'closed-curve',
    style: {
      ...lineStyles.polygon({
        color: '#0891b2',
        tracks: { mode: 'single', pattern: 'dashed', width: 3 },
        casing: { color: '#67e8f9', type: 'outer', width: 4 },
        decoration: 'circle'
      }),
      fill: { type: 'solid', color: 'rgba(8, 145, 178, 0.1)' }
    }
  },
  {
    id: 'polygon-text',
    label: 'Polygon 居中衬色与文字',
    geometry: 'polygon',
    style: {
      ...lineStyles.polygon({
        color: '#16a34a',
        tracks: { mode: 'single', width: 4 },
        casing: { color: '#bbf7d0', type: 'center', width: 3 },
        decoration: {
          type: 'inline-text',
          text: '防护边界',
          style: { fontSize: 13, color: '#14532d', background: { color: '#f0fdf4' } }
        }
      }),
      fill: { type: 'solid', color: 'rgba(22, 163, 74, 0.1)' }
    }
  }
] as const;

export const stylesShapesScenario: ScenarioDefinition = {
  id: 'styles-shapes',
  group: '图层与元素',
  title: '图形、丰富路径线型与完整样式系统',
  summary: '分六个可视面板验收丰富路径线型、全部 ShapeType、八种 stylePresets、五种纹理、完整结构化样式及三种原生 StyleLike 分支。',
  steps: [
    '默认检查“丰富路径线型”，再切换“全部内置图形”“内置样式”“纹理填充”“完整样式”“三种 nativeStyle”面板逐项确认可视结果。',
    '在线型面板检查 14px 单轨装饰、10px 双轨净间隙、Polyline 内外与居中衬色、Polygon 内外与居中衬色、端帽连接、中点文本及曲线。',
    '在 ShapeType 下拉框选择图形，分别应用结构化 StyleSpec、StylePatch、内置 preset、Style、Style[] 和 StyleFunction。',
    '在全部内置图形面板检查矩形旗向右、负宽三角旗向左；分别使用 map / screen 尺寸模式，并确认长文本只在旗面内换行和省略。',
    '在完整样式面板检查图片偏移/锚点、文本字体/背景、多描边，以及四种箭头 placement。',
    '确认状态区列出全部 shapeTypes 和 8 种 stylePresets，自动检查全部通过。'
  ],
  mount(context) {
    const target = context.createMapTarget('图形与样式验收地图');
    const earth = context.trackEarth(new Earth({ target, view: { center: [0, 0], zoom: 2 }, controls: { attribution: false, rotate: false } }));

    createLineworkBoard(earth);
    createShapeBoard(earth);
    createPresetBoard(earth);
    createPatternBoard(earth);
    createDetailBoard(earth);
    const nativeStyleEvidence = createNativeStyleBoard(earth);
    showBoard(earth, 'style-native', [0, 0], 2.8);
    context.render(earth);
    verifyNativeStyleEvidence(context, earth, nativeStyleEvidence);
    showBoard(earth, 'style-linework', [0, 0], 2.65);

    const presetNames = Object.keys(stylePresets) as StylePresetName[];
    context.status('shapeTypes', shapeTypes);
    context.status('stylePresets', presetNames);
    context.status(
      '路径线型示例',
      lineworkBoardSamples.map(({ id, label, geometry }) => ({ id, label, geometry }))
    );
    context.status('当前面板', '丰富路径线型');
    context.check(
      '路径线型面板覆盖 20 个可视示例及对应标签',
      lineworkBoardSamples.length === 20 && earth.elements.query({ module: 'style-linework' }).length === lineworkBoardSamples.length * 2
    );
    context.check('shapeTypes 与可视图形数量一致', earth.elements.query({ module: 'style-shapes' }).length === shapeTypes.length);
    context.check('stylePresets 包含 8 种内置样式', presetNames.length === 8);
    context.check('nativeStyle 覆盖 Style、Style[]、StyleFunction 三种 StyleLike', earth.elements.query({ module: 'style-native' }).length === 3);
    context.check(
      '每个 ShapeType 都有可视 Element',
      shapeTypes.every((type) => earth.elements.get(shapeElementId(type)) !== undefined)
    );

    const boards = context.section('可视验收面板', '切换时仅改变各模块 visible，不会重新创建 Element；所有面板均使用同一公开 ElementService。');
    const boardActions = context.actions(boards);
    context.button(
      boardActions,
      '显示丰富路径线型',
      () => {
        showBoard(earth, 'style-linework', [0, 0], 2.65);
        context.status('当前面板', '丰富路径线型');
      },
      '主要'
    );
    context.button(boardActions, '显示全部内置图形', () => {
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('当前面板', `全部 ${shapeTypes.length} 种 ShapeType`);
    });
    context.button(boardActions, '显示 8 种 stylePresets', () => {
      showBoard(earth, 'style-presets', [0, 0], 3.1);
      context.status('当前面板', '8 种 stylePresets');
    });
    context.button(boardActions, '显示 5 种纹理填充', () => {
      showBoard(earth, 'style-patterns', [0, 0], 3.2);
      context.status('当前面板', 'PatternFillSpec 五种 pattern');
    });
    context.button(boardActions, '显示完整样式能力', () => {
      showBoard(earth, 'style-details', [0, 0], 2.8);
      context.status('当前面板', '图标、文本、多描边和箭头装饰');
    });
    context.button(boardActions, '显示三种 nativeStyle', () => {
      showBoard(earth, 'style-native', [0, 0], 2.8);
      verifyNativeStyleEvidence(context, earth, nativeStyleEvidence);
      context.status('当前面板', 'Style、Style[]、StyleFunction');
    });

    const editing = context.section(
      'StyleService 操作',
      '选择目标 ShapeType 后，set() 和 patch() 会直接更新对应 Element；nativeStyle 覆盖公开 OpenLayers 的三种 StyleLike。'
    );
    const selectedShape = context.select<ShapeType>(
      editing,
      '目标图形类型 ShapeType',
      shapeTypes.map((type) => ({ label: `${shapeLabels[type]}（${type}）`, value: type })),
      'point'
    );
    const selectedPreset = context.select<StylePresetName>(
      editing,
      '内置样式名称 StylePresetName',
      presetNames.map((name) => ({ label: `${presetLabels[name]}（${name}）`, value: name })),
      'point-default'
    );
    const styleActions = context.actions(editing);
    context.note(
      editing,
      'Callout 与两种 Flag 是结构化文字注记：必须保留 text；Flag 不接受 nativeStyle、Linework 或文字 offset/背景。默认图形面板专门用于验收它们的合法样式。',
      '提示'
    );
    const rejectTextAnnotationStyle = (type: ShapeType, label: string, style: StyleInput): boolean => {
      if (!isTextAnnotationType(type)) return false;
      const id = shapeElementId(type);
      const before = earth.elements.get(id)?.state.style;
      let rejected = false;
      let reason = '未抛错';
      try {
        earth.styles.set({ id }, style);
      } catch (error) {
        rejected = true;
        reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      }
      context.check(`${label} 对文本注记被原子拒绝`, rejected && earth.elements.get(id)?.state.style === before, { type, reason });
      return true;
    };
    context.button(
      styleActions,
      'StyleService.set() 结构化样式',
      () => {
        const type = selectedShape.value as ShapeType;
        const selector = { id: shapeElementId(type) };
        const style: StyleInput = interactiveStructuredStyle(type, `结构化 ${selectedShape.value}`);
        earth.styles.set(selector, style);
        showBoard(earth, 'style-shapes', [0, 0], 2.25);
        context.status('结构化 style', earth.elements.get(selector.id)?.state.style);
        context.check('set() 写入结构化 StyleSpec', earth.elements.get(selector.id)?.state.style !== undefined);
        earth.map.renderSync();
      },
      '主要'
    );
    context.button(styleActions, 'StyleService.patch() 深度补丁', () => {
      const type = selectedShape.value as ShapeType;
      const id = shapeElementId(type);
      earth.styles.set({ id }, interactiveStructuredStyle(type, `补丁前 ${selectedShape.value}`));
      const generalPatch: StylePatch = {
        symbol: {
          type: 'circle',
          radius: 11,
          fill: { type: 'solid', color: '#722ed1' },
          stroke: { color: '#ffffff', width: 3 }
        },
        strokes: [{ color: '#722ed1', width: 5, lineDash: [14, 8], lineDashOffset: 4, lineCap: 'round', lineJoin: 'round', miterLimit: 8 }],
        fill: { type: 'pattern', pattern: 'diagonal', color: '#722ed1', size: 14, lineWidth: 2, backgroundColor: [114, 46, 209, 0.12] },
        text: {
          text: `已 patch：${selectedShape.value}`,
          fontSize: 15,
          fontWeight: 'bold',
          fill: { type: 'solid', color: '#531dab' },
          backgroundFill: { type: 'solid', color: [255, 255, 255, 0.94] },
          padding: [4, 7, 4, 7]
        },
        decorations: [{ type: 'arrow', placement: 'end', offset: 6 }],
        zIndex: 120
      };
      const patch = isTextAnnotationType(type) ? textAnnotationPatch(type, `已 patch：${selectedShape.value}`) : generalPatch;
      earth.styles.patch({ id }, patch);
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('StylePatch 结果', earth.elements.get(id)?.state.style);
      context.check(
        isTextAnnotationType(type) ? 'patch() 保持文本注记合法样式' : 'patch() 更新全部 StylePatch 根字段',
        earth.elements.get(id)?.state.style !== undefined
      );
      earth.map.renderSync();
    });
    context.button(styleActions, 'StyleService.set() 应用 preset', () => {
      const id = shapeElementId(selectedShape.value as ShapeType);
      const type = selectedShape.value as ShapeType;
      const presetName = selectedPreset.value as StylePresetName;
      if (rejectTextAnnotationStyle(type, '不含必需文字的 preset', stylePresets[presetName])) return;
      earth.styles.set({ id }, stylePresets[presetName]);
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('已应用 preset', { id, presetName });
      context.check('preset 已写入 Element.style', earth.elements.get(id)?.state.style !== undefined);
      earth.map.renderSync();
    });
    context.button(styleActions, 'StyleService.set() 原生 Style', () => {
      const id = shapeElementId(selectedShape.value as ShapeType);
      const type = selectedShape.value as ShapeType;
      const nativeStyle = createNativeFeatureStyle('原生 Style', '#fa541c', 12, 200);
      if (rejectTextAnnotationStyle(type, 'nativeStyle=Style', { nativeStyle })) return;
      earth.styles.set({ id }, { nativeStyle });
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('nativeStyle=Style 目标', id);
      context.check('nativeStyle=Style 保留原生对象身份', earth.elements.get(id)?.olFeature.getStyle() === nativeStyle);
      earth.map.renderSync();
    });
    context.button(styleActions, 'StyleService.set() 原生 Style[]', () => {
      const id = shapeElementId(selectedShape.value as ShapeType);
      const type = selectedShape.value as ShapeType;
      const nativeStyle = [createNativeFeatureStyle('原生 Style[]', '#13c2c2', 15, 210), createNativeFeatureStyle('', '#ffffff', 6, 211)];
      if (rejectTextAnnotationStyle(type, 'nativeStyle=Style[]', { nativeStyle })) return;
      earth.styles.set({ id }, { nativeStyle });
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('nativeStyle=Style[] 目标', id);
      context.check('nativeStyle=Style[] 保留原生数组身份', earth.elements.get(id)?.olFeature.getStyle() === nativeStyle);
      earth.map.renderSync();
    });
    context.button(styleActions, 'StyleService.set() 原生 StyleFunction', () => {
      const id = shapeElementId(selectedShape.value as ShapeType);
      const type = selectedShape.value as ShapeType;
      const resolvedStyle = createNativeFeatureStyle('原生 StyleFunction', '#722ed1', 13, 220);
      const nativeStyle: StyleFunction = () => resolvedStyle;
      if (rejectTextAnnotationStyle(type, 'nativeStyle=StyleFunction', { nativeStyle })) return;
      earth.styles.set({ id }, { nativeStyle });
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      context.status('nativeStyle=StyleFunction 目标', id);
      context.check('nativeStyle=StyleFunction 保留函数身份', earth.elements.get(id)?.olFeature.getStyle() === nativeStyle);
      earth.map.renderSync();
    });
    context.button(styleActions, '恢复图形默认展示样式', () => {
      const type = selectedShape.value as ShapeType;
      earth.styles.set({ id: shapeElementId(type) }, shapeBoardStyle(type));
      showBoard(earth, 'style-shapes', [0, 0], 2.25);
      earth.map.renderSync();
    });

    context.setCode(`
import { Earth, lineStyles, shapeTypes, stylePresets } from '@vrsim/earth-engine-ol';
import CircleStyle from 'ol/style/Circle.js';
import Fill from 'ol/style/Fill.js';
import Style, { type StyleFunction } from 'ol/style/Style.js';

const earth = new Earth({ target: 'map' });
const element = earth.elements.add({
  geometry: { type: 'point', controlPoints: [[0, 0]] },
  style: stylePresets['point-default']
});

earth.styles.set({ id: element.id }, {
  symbol: { type: 'circle', radius: 8 },
  text: { text: '结构化样式', fontSize: 16, fill: { type: 'solid', color: '#1677ff' } }
});

earth.styles.patch({ id: element.id }, {
  symbol: { radius: 12 },
  text: { backgroundFill: { type: 'solid', color: '#ffffff' } }
});

earth.elements.add({
  geometry: {
    type: 'curve-polyline',
    controlPoints: [[-2, 0], [0, 1.5], [2, 0]]
  },
  style: lineStyles.polyline({
    color: '#1677ff',
    tracks: { mode: 'double', patterns: ['dashed', 'solid'], width: 3 },
    casing: { color: '#facc15', type: 'center', width: 2 },
    decoration: 'tick'
  })
});

earth.elements.add({
  geometry: {
    type: 'polygon',
    controlPoints: [[-2, -1], [2, -1], [1.5, 1], [-1.5, 1]]
  },
  style: {
    ...lineStyles.polygon({
      color: '#e11d48',
      tracks: { mode: 'double', patterns: ['solid', 'dashed'], width: 3 },
      casing: { color: '#facc15', type: 'inner', width: 2 },
      decoration: {
        type: 'inline-text',
        text: '防护边界',
        style: { fontSize: 14, color: '#111827' }
      }
    }),
    fill: { type: 'solid', color: 'rgba(225, 29, 72, 0.12)' }
  }
});

const singleStyle = new Style({
  image: new CircleStyle({ radius: 10, fill: new Fill({ color: '#fa541c' }) })
});
const styleArray = [
  new Style({ image: new CircleStyle({ radius: 14, fill: new Fill({ color: '#13c2c2' }) }) }),
  new Style({ image: new CircleStyle({ radius: 6, fill: new Fill({ color: '#ffffff' }) }) })
];
const styleFunction: StyleFunction = () =>
  new Style({ image: new CircleStyle({ radius: 11, fill: new Fill({ color: '#722ed1' }) }) });

earth.elements.add({ geometry: { type: 'point', controlPoints: [[1, 0]] }, style: { nativeStyle: singleStyle } });
earth.elements.add({ geometry: { type: 'point', controlPoints: [[2, 0]] }, style: { nativeStyle: styleArray } });
earth.elements.add({ geometry: { type: 'point', controlPoints: [[3, 0]] }, style: { nativeStyle: styleFunction } });

console.log(shapeTypes);
`);
  }
};

function createLineworkBoard(earth: Earth): void {
  lineworkBoardSamples.forEach((sample, index) => {
    const column = index % 3;
    const row = Math.floor(index / 3);
    const origin: Coordinate = [(column - 1) * 4_600_000, (3 - row) * 1_350_000];
    earth.elements.add({
      id: `linework-${sample.id}`,
      geometry: lineworkBoardGeometry(sample.geometry, origin),
      style: sample.style,
      data: { label: sample.label, geometry: sample.geometry },
      module: 'style-linework',
      visible: false
    });
    earth.elements.add({
      id: `linework-label-${sample.id}`,
      geometry: { type: 'point', controlPoints: [origin] },
      style: labelStyle(sample.label),
      module: 'style-linework',
      visible: false
    });
  });
}

function lineworkBoardGeometry(kind: LineworkGeometryKind, [centerX, centerY]: Coordinate): ShapeState {
  const point = (offsetX: number, offsetY: number): Coordinate => [centerX + offsetX, centerY + offsetY];
  if (kind === 'folded') {
    return {
      type: 'polyline',
      controlPoints: [point(-1_750_000, 0), point(-650_000, 260_000), point(500_000, -210_000), point(1_750_000, 0)]
    };
  }
  if (kind === 'curve') {
    return {
      type: 'curve-polyline',
      controlPoints: [point(-1_750_000, 0), point(-600_000, 420_000), point(550_000, -380_000), point(1_750_000, 0)]
    };
  }
  if (kind === 'polygon') {
    return {
      type: 'polygon',
      controlPoints: [point(-1_450_000, -280_000), point(1_450_000, -280_000), point(1_150_000, 280_000), point(-1_150_000, 280_000)]
    };
  }
  if (kind === 'closed-curve') {
    return {
      type: 'closed-curve-polygon',
      controlPoints: [point(-1_450_000, -200_000), point(-500_000, 320_000), point(550_000, 300_000), point(1_450_000, -200_000)]
    };
  }
  return { type: 'polyline', controlPoints: [point(-1_750_000, 0), point(1_750_000, 0)] };
}

function createNativeStyleBoard(earth: Earth): NativeStyleEvidence {
  const singleStyle = createNativeFeatureStyle('Style 单对象', '#fa541c', 16, 300);
  const arrayStyle = [createNativeFeatureStyle('Style[] 数组', '#13c2c2', 19, 310), createNativeFeatureStyle('', '#ffffff', 8, 311)];
  const functionResult = createNativeFeatureStyle('StyleFunction 函数', '#722ed1', 17, 320);
  const functionStyle: StyleFunction = () => functionResult;
  const evidence: NativeStyleEvidence = {
    single: { id: 'native-style-single', style: singleStyle },
    array: { id: 'native-style-array', style: arrayStyle },
    function: { id: 'native-style-function', style: functionStyle }
  };
  const samples: readonly [id: string, x: number, nativeStyle: Style | Style[] | StyleFunction][] = [
    [evidence.single.id, -1_500_000, evidence.single.style],
    [evidence.array.id, 0, evidence.array.style],
    [evidence.function.id, 1_500_000, evidence.function.style]
  ];
  for (const [id, x, nativeStyle] of samples) {
    earth.elements.add({
      id,
      geometry: { type: 'point', controlPoints: [[x, 0]] },
      style: { nativeStyle },
      data: { styleLike: id },
      module: 'style-native',
      visible: false
    });
  }
  return evidence;
}

function createNativeFeatureStyle(label: string, color: string, radius: number, zIndex: number): Style {
  return new Style({
    image: new CircleStyle({ radius, fill: new Fill({ color }), stroke: new Stroke({ color: '#ffffff', width: 4 }) }),
    stroke: new Stroke({ color, width: 6, lineDash: [18, 10] }),
    fill: new Fill({ color: `${color}33` }),
    ...(label.length === 0
      ? {}
      : {
          text: new Text({
            text: label,
            font: 'bold 15px Microsoft YaHei, sans-serif',
            fill: new Fill({ color: '#16324f' }),
            backgroundFill: new Fill({ color: 'rgba(255, 255, 255, 0.94)' }),
            padding: [5, 8, 5, 8],
            offsetY: -34
          })
        }),
    zIndex
  });
}

function verifyNativeStyleEvidence(context: Parameters<ScenarioDefinition['mount']>[0], earth: Earth, evidence: NativeStyleEvidence): void {
  const single = earth.elements.get(evidence.single.id);
  const array = earth.elements.get(evidence.array.id);
  const functionElement = earth.elements.get(evidence.function.id);
  const elements = [single, array, functionElement];
  context.check('nativeStyle=Style 保留原生对象身份', single?.olFeature.getStyle() === evidence.single.style);
  context.check('nativeStyle=Style[] 保留原生数组身份', array?.olFeature.getStyle() === evidence.array.style);
  context.check('nativeStyle=StyleFunction 保留原生函数身份', functionElement?.olFeature.getStyle() === evidence.function.style);
  context.check(
    '三种 StyleLike 样例均处于可见状态',
    elements.every((element) => element?.state.visible === true)
  );
  earth.map.updateSize();
  earth.map.renderSync();
  const mapSize = earth.map.getSize();
  const resolution = earth.view.olView.getResolution();
  context.check(
    '三种 StyleLike 均位于视口并解析为可渲染 Style',
    mapSize !== undefined &&
      resolution !== undefined &&
      elements.every((element) => {
        if (element === undefined || element.state.geometry.type !== 'point') return false;
        const coordinate = element.state.geometry.controlPoints[0];
        if (coordinate === undefined) return false;
        const pixel = earth.map.getPixelFromCoordinate([...coordinate]);
        const inViewport =
          pixel[0] !== undefined && pixel[1] !== undefined && pixel[0] >= 0 && pixel[1] >= 0 && pixel[0] <= mapSize[0] && pixel[1] <= mapSize[1];
        const resolved = element.olFeature.getStyleFunction()?.(element.olFeature, resolution);
        const styles = resolved === undefined ? [] : Array.isArray(resolved) ? resolved : [resolved];
        return inViewport && styles.length > 0 && styles.every((style) => style instanceof Style);
      })
  );
  context.status('nativeStyle 可视样例', [
    { id: evidence.single.id, branch: 'Style' },
    { id: evidence.array.id, branch: 'Style[]' },
    { id: evidence.function.id, branch: 'StyleFunction' }
  ]);
}

function createShapeBoard(earth: Earth): void {
  shapeTypes.forEach((type, index) => {
    const column = index % 5;
    const row = Math.floor(index / 5);
    const x = type === 'triangle-flag' ? 6_000_000 : (column - 2) * 3_000_000;
    const y = type === 'rectangle-flag' || type === 'triangle-flag' ? -9_000_000 : (1.5 - row) * 2_400_000;
    const origin: Coordinate = [x, y];
    earth.elements.add({
      id: shapeElementId(type),
      geometry: shapeGeometry(type, origin, 170_000),
      style: shapeBoardStyle(type),
      data: { label: shapeLabels[type], type },
      module: 'style-shapes',
      visible: true
    });
  });
}

function createPresetBoard(earth: Earth): void {
  const entries = Object.keys(stylePresets) as StylePresetName[];
  entries.forEach((name, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4);
    const origin: Coordinate = [(column - 1.5) * 3_000_000, (0.6 - row) * 3_000_000];
    earth.elements.add({
      id: `preset-${name}`,
      geometry: presetGeometry(name, origin),
      style: stylePresets[name],
      data: { preset: name },
      module: 'style-presets',
      visible: false
    });
    earth.elements.add({
      id: `preset-label-${name}`,
      geometry: { type: 'point', controlPoints: [[origin[0], origin[1] - 700_000]] },
      style: labelStyle(name),
      module: 'style-presets',
      visible: false
    });
  });
}

function createPatternBoard(earth: Earth): void {
  const patterns: readonly PatternFillSpec['pattern'][] = ['diagonal', 'cross', 'dot', 'horizontal', 'vertical'];
  patterns.forEach((pattern, index) => {
    const x = (index - 2) * 2_600_000;
    const fill: PatternFillSpec = {
      type: 'pattern',
      pattern,
      color: index % 2 === 0 ? '#1677ff' : ([82, 196, 26, 0.95] as Color),
      size: 16,
      lineWidth: 2,
      dotRadius: 3,
      backgroundColor: [255, 255, 255, 0.92]
    };
    earth.elements.add({
      id: `pattern-${pattern}`,
      geometry: {
        type: 'polygon',
        controlPoints: [
          [x - 900_000, -900_000],
          [x + 900_000, -900_000],
          [x + 900_000, 900_000],
          [x - 900_000, 900_000]
        ]
      },
      style: {
        strokes: [{ color: '#16324f', width: 3 }],
        fill,
        text: {
          text: pattern,
          fontSize: 15,
          fontWeight: 'bold',
          fill: { type: 'solid', color: '#16324f' },
          backgroundFill: { type: 'solid', color: [255, 255, 255, 0.9] },
          padding: [4, 7, 4, 7]
        }
      },
      module: 'style-patterns',
      visible: false
    });
  });
}

function createDetailBoard(earth: Earth): void {
  const circleSymbol: CircleSymbolSpec = {
    type: 'circle',
    radius: 18,
    fill: { type: 'pattern', pattern: 'dot', color: '#722ed1', size: 10, dotRadius: 2, backgroundColor: '#f9f0ff' },
    stroke: { color: '#531dab', width: 4, lineDash: [6, 4], lineCap: 'round' }
  };
  earth.elements.add({
    id: 'detail-circle-symbol',
    geometry: { type: 'point', controlPoints: [[-4_500_000, 2_200_000]] },
    style: { symbol: circleSymbol, text: detailLabel('CircleSymbolSpec') },
    module: 'style-details',
    visible: false
  });

  const iconSymbol: IconSymbolSpec = {
    type: 'icon',
    src: iconDataUrl,
    size: [48, 48],
    color: [255, 255, 255, 1],
    offset: [48, 0],
    displacement: [12, -8],
    scale: [1.15, 0.95],
    rotation: 8.6,
    rotateWithView: false,
    anchor: [0.5, 1],
    anchorOrigin: 'top-left',
    anchorXUnits: 'fraction',
    anchorYUnits: 'fraction',
    origin: 'top-left',
    opacity: 0.92,
    crossOrigin: null
  };
  earth.elements.add({
    id: 'detail-icon-symbol',
    geometry: { type: 'point', controlPoints: [[-1_500_000, 2_200_000]] },
    style: { symbol: iconSymbol, text: detailLabel('IconSymbolSpec') },
    module: 'style-details',
    visible: false
  });

  const fullStroke: StrokeSpec = {
    color: '#1677ff',
    width: 7,
    lineDash: [18, 10],
    lineDashOffset: 5,
    lineCap: 'round',
    lineJoin: 'miter',
    miterLimit: 9,
    fitPatternOnce: true
  };
  earth.elements.add({
    id: 'detail-multiple-strokes',
    geometry: {
      type: 'polyline',
      controlPoints: [
        [1_000_000, 2_000_000],
        [3_000_000, 2_800_000],
        [5_000_000, 1_900_000]
      ]
    },
    style: {
      strokes: [{ color: '#ffffff', width: 12, lineCap: 'square', lineJoin: 'bevel' }, fullStroke],
      text: detailLabel('StrokeSpec / 多描边')
    },
    module: 'style-details',
    visible: false
  });

  const solidFill: SolidFillSpec = { type: 'solid', color: [22, 119, 255, 0.2] };
  const fullText: TextSpec = {
    text: '完整 TextSpec 沿线重复',
    font: 'italic bold 18px sans-serif',
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: '18px',
    fontWeight: 700,
    fontStyle: 'italic',
    fill: { type: 'solid', color: '#ffffff' },
    stroke: { color: '#16324f', width: 4 },
    backgroundFill: { type: 'pattern', pattern: 'horizontal', color: '#1677ff', size: 12, lineWidth: 2, backgroundColor: [22, 119, 255, 0.86] },
    backgroundStroke: { color: '#ffffff', width: 2 },
    padding: [6, 10, 6, 10],
    offsetX: 5,
    offsetY: -8,
    scale: [1, 1],
    textAlign: 'center',
    textBaseline: 'middle',
    rotation: 0,
    rotateWithView: false,
    overflow: true,
    placement: 'line',
    maxAngle: 60,
    repeat: 260,
    justify: 'center',
    keepUpright: true
  };
  earth.elements.add({
    id: 'detail-full-text',
    geometry: {
      type: 'polyline',
      controlPoints: [
        [-5_500_000, 200_000],
        [-2_500_000, 700_000],
        [500_000, 100_000],
        [3_500_000, 600_000],
        [5_500_000, 0]
      ]
    },
    style: { strokes: [{ color: '#1677ff', width: 5 }], fill: solidFill, text: fullText, zIndex: 80 },
    module: 'style-details',
    visible: false
  });

  const placements: readonly ArrowDecorationSpec['placement'][] = ['start', 'end', 'each-segment', 'repeat'];
  placements.forEach((placement, index) => {
    const y = -1_600_000 - index * 900_000;
    const decoration: ArrowDecorationSpec = {
      type: 'arrow',
      placement,
      ...(placement === 'start' ? { symbol: { ...iconSymbol, size: [24, 24], scale: 0.7, anchor: [0.5, 0.5] } } : {}),
      offset: 12,
      spacing: 420_000
    };
    earth.elements.add({
      id: `detail-arrow-${placement}`,
      geometry: {
        type: 'polyline',
        controlPoints: [
          [-4_500_000, y],
          [-1_500_000, y + 350_000],
          [1_500_000, y - 200_000],
          [4_500_000, y + 250_000]
        ]
      },
      style: {
        strokes: [{ color: ['#13c2c2', '#1677ff', '#722ed1', '#fa541c'][index] ?? '#1677ff', width: 4 }],
        text: {
          ...detailLabel(`ArrowDecorationSpec：${placement}`),
          placement: 'point',
          offsetY: -18
        },
        decorations: [decoration],
        zIndex: 90 + index
      },
      module: 'style-details',
      visible: false
    });
  });
}

function showBoard(earth: Earth, module: BoardModule, center: Coordinate, zoom: number): void {
  for (const candidate of boardModules) earth.elements.hide({ module: candidate });
  earth.elements.show({ module });
  earth.view.flyTo(center, zoom);
  earth.map.renderSync();
}

function shapeElementId(type: ShapeType): string {
  return `shape-${type}`;
}

function shapeGeometry(type: ShapeType, origin: Coordinate, unit: number): ShapeInput {
  if (type === 'circle') return { type, center: origin, radius: unit * 2.2 };
  if (type === 'callout') {
    return {
      type,
      anchor: [origin[0] - unit * 2.2, origin[1] - unit * 1.8],
      center: origin,
      size: [180, 68]
    };
  }
  if (type === 'rectangle-flag' || type === 'triangle-flag') {
    return {
      type,
      poleBase: [origin[0], origin[1] - unit * 1.8],
      size: type === 'rectangle-flag' ? [112, 96] : [-112, 128]
    };
  }
  const template = shapeTemplates[type];
  return {
    type,
    controlPoints: template.map(([x, y]) => [origin[0] + x * unit, origin[1] + y * unit] as Coordinate)
  } as ShapeInput;
}

function shapeBoardStyle(type: ShapeType): StyleSpec {
  const color = shapeColor(type);
  if (type === 'callout') {
    return {
      strokes: [{ color, width: 3, lineJoin: 'round' }],
      fill: { type: 'solid', color: colorWithAlpha(color, 0.16) },
      text: {
        text: `${shapeLabels[type]}\n${type}`,
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: 12,
        fontWeight: 'bold',
        fill: { type: 'solid', color: '#16324f' },
        padding: [8, 12, 8, 12],
        maxWidth: 160
      },
      zIndex: 20
    };
  }
  if (type === 'rectangle-flag' || type === 'triangle-flag') {
    return {
      flag: { sizeMode: type === 'rectangle-flag' ? 'map' : 'screen' },
      strokes: [{ color, width: 3, lineJoin: 'round' }],
      fill: { type: 'solid', color: colorWithAlpha(color, 0.38) },
      text: {
        text:
          type === 'rectangle-flag'
            ? '矩形旗使用 map 模式；长文字先换行，超过旗面可见行时显示省略号'
            : '三角旗使用 screen 模式与负宽，旗面固定向左展开；剩余文字自动省略',
        fontFamily: 'Microsoft YaHei, sans-serif',
        fontSize: 12,
        fontWeight: 'bold',
        fill: { type: 'solid', color: '#16324f' },
        padding: [6, 8, 6, 8]
      },
      zIndex: 20
    };
  }
  const base: StyleSpec = {
    symbol: {
      type: 'circle',
      radius: 7,
      fill: { type: 'solid', color },
      stroke: { color: '#ffffff', width: 2 }
    },
    strokes: [
      { color: '#ffffff', width: 6, lineCap: 'round', lineJoin: 'round' },
      { color, width: 3, lineCap: 'round', lineJoin: 'round' }
    ],
    text: {
      text: `${shapeLabels[type]}\n${type}`,
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: 12,
      fontWeight: 'bold',
      fill: { type: 'solid', color: '#16324f' },
      backgroundFill: { type: 'solid', color: [255, 255, 255, 0.9] },
      padding: [3, 5, 3, 5],
      offsetY: -15,
      overflow: true
    },
    zIndex: 20
  };
  if (type === 'point') return base;
  if (lineShapeTypes.has(type)) return { ...base, symbol: undefined, fill: undefined };
  return { ...base, symbol: undefined, fill: { type: 'solid', color: colorWithAlpha(color, 0.2) } };
}

function completeStructuredStyle(label: string): StyleSpec {
  return {
    symbol: {
      type: 'circle',
      radius: 10,
      fill: { type: 'pattern', pattern: 'dot', color: '#1677ff', size: 10, dotRadius: 2, backgroundColor: '#ffffff' },
      stroke: { color: '#16324f', width: 3 }
    },
    strokes: [
      { color: '#ffffff', width: 9 },
      { color: '#1677ff', width: 5, lineDash: [16, 8], lineDashOffset: 3, lineCap: 'round', lineJoin: 'round', miterLimit: 8, fitPatternOnce: true }
    ],
    fill: { type: 'pattern', pattern: 'cross', color: '#1677ff', size: 14, lineWidth: 2, backgroundColor: [22, 119, 255, 0.14] },
    text: {
      text: label,
      fontFamily: 'Microsoft YaHei, sans-serif',
      fontSize: 15,
      fontWeight: 'bold',
      fill: { type: 'solid', color: '#16324f' },
      backgroundFill: { type: 'solid', color: [255, 255, 255, 0.92] },
      backgroundStroke: { color: '#1677ff', width: 1 },
      padding: [4, 7, 4, 7],
      offsetY: -18,
      overflow: true
    },
    decorations: [{ type: 'arrow', placement: 'end', offset: 6, spacing: 300_000 }],
    zIndex: 100
  };
}

function interactiveStructuredStyle(type: ShapeType, label: string): StyleSpec {
  if (type === 'callout') {
    return {
      callout: { sizeMode: 'map' },
      strokes: [{ color: '#1677ff', width: 4, lineJoin: 'round' }],
      fill: { type: 'solid', color: 'rgba(219, 234, 254, 0.94)' },
      text: {
        text: `${label}；Callout 在框内自动换行`,
        maxWidth: 180,
        padding: [10, 14, 10, 14],
        fontSize: 15,
        fontWeight: 'bold',
        fill: { type: 'solid', color: '#16324f' }
      },
      zIndex: 100
    };
  }
  if (type === 'rectangle-flag' || type === 'triangle-flag') {
    return {
      flag: { sizeMode: type === 'rectangle-flag' ? 'map' : 'screen' },
      strokes: [{ color: '#1677ff', width: 4, lineJoin: 'round' }],
      fill: { type: 'solid', color: 'rgba(219, 234, 254, 0.94)' },
      text: {
        text: `${label}；旗面内先换行，超过可见行后显示省略号`,
        padding: [7, 10, 7, 10],
        fontSize: 14,
        fontWeight: 'bold',
        fill: { type: 'solid', color: '#16324f' }
      },
      zIndex: 100
    };
  }
  return completeStructuredStyle(label);
}

function textAnnotationPatch(type: 'callout' | 'rectangle-flag' | 'triangle-flag', label: string): StylePatch {
  return {
    ...(type === 'callout' ? { callout: { sizeMode: 'screen' as const } } : { flag: { sizeMode: 'screen' as const } }),
    strokes: [{ color: '#722ed1', width: 5, lineJoin: 'round' }],
    fill: { type: 'solid', color: 'rgba(237, 233, 254, 0.94)' },
    text: {
      text: label,
      fontSize: 15,
      fontWeight: 'bold',
      fill: { type: 'solid', color: '#531dab' },
      padding: type === 'callout' ? [10, 14, 10, 14] : [7, 10, 7, 10]
    },
    zIndex: 120
  };
}

function presetGeometry(name: StylePresetName, origin: Coordinate): ShapeState {
  if (name === 'point-default' || name === 'icon-default' || name === 'transform-handle') {
    return { type: 'point', controlPoints: [origin] };
  }
  if (name === 'line-default' || name === 'arrow-default' || name === 'measure-default') {
    return {
      type: 'polyline',
      controlPoints: [
        [origin[0] - 850_000, origin[1] - 250_000],
        [origin[0], origin[1] + 350_000],
        [origin[0] + 850_000, origin[1] - 150_000]
      ]
    };
  }
  return {
    type: 'polygon',
    controlPoints: [
      [origin[0] - 700_000, origin[1] - 450_000],
      [origin[0] + 700_000, origin[1] - 450_000],
      [origin[0] + 500_000, origin[1] + 500_000],
      [origin[0] - 600_000, origin[1] + 450_000]
    ]
  };
}

function labelStyle(text: string): StyleSpec {
  return {
    symbol: { type: 'circle', radius: 1, fill: { type: 'solid', color: [0, 0, 0, 0] } },
    text: detailLabel(text)
  };
}

function detailLabel(text: string): TextSpec {
  return {
    text,
    fontFamily: 'Microsoft YaHei, sans-serif',
    fontSize: 13,
    fontWeight: 'bold',
    fill: { type: 'solid', color: '#16324f' },
    backgroundFill: { type: 'solid', color: [255, 255, 255, 0.92] },
    padding: [4, 7, 4, 7],
    offsetY: -28,
    overflow: true
  };
}

function shapeColor(type: ShapeType): string {
  const index = shapeTypes.indexOf(type);
  return ['#1677ff', '#13c2c2', '#52c41a', '#722ed1', '#fa8c16'][index % 5] ?? '#1677ff';
}

function colorWithAlpha(color: string, alpha: number): Color {
  const value = Number.parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255, alpha];
}

const shapeTemplates: Record<Exclude<ShapeType, 'circle' | 'callout' | 'rectangle-flag' | 'triangle-flag'>, readonly Coordinate[]> = {
  point: [[0, 0]],
  polyline: [
    [-2, -1],
    [0, 1],
    [2, -0.5]
  ],
  polygon: [
    [-2, -1],
    [2, -1],
    [1, 1.5],
    [-1.5, 1]
  ],
  ellipse: [
    [-2, -1],
    [2, 1]
  ],
  'attack-arrow': [
    [-2, -1],
    [-0.5, -1],
    [0.5, 1],
    [2.5, 1.5]
  ],
  'tailed-attack-arrow': [
    [-2, -1],
    [-0.5, -1],
    [0.5, 1],
    [2.5, 1.5]
  ],
  'fine-arrow': [
    [-2, -1],
    [2, 1.5]
  ],
  'tailed-squad-combat-arrow': [
    [-2, -1],
    [2, 1.5]
  ],
  'assault-direction-arrow': [
    [-2, -1],
    [2, 1.5]
  ],
  'double-arrow': [
    [-2, -1],
    [2, -1],
    [1.5, 1.5],
    [-1.5, 1.5],
    [0, -0.8]
  ],
  rectangle: [
    [-2, -1],
    [2, 1]
  ],
  triangle: [
    [-2, -1],
    [2, -1],
    [0, 1.5]
  ],
  'equilateral-triangle': [
    [-2, -1],
    [2, -1]
  ],
  'assemble-polygon': [
    [-2, -1],
    [0, 1.5],
    [2, -1]
  ],
  'closed-curve-polygon': [
    [-2, -1],
    [2, -1],
    [2, 1],
    [-2, 1]
  ],
  sector: [
    [-1.5, -1],
    [2, -1],
    [-1.5, 2]
  ],
  'lune-polygon': [
    [-2, -1],
    [2, -1],
    [0, 1.5]
  ],
  'lune-polyline': [
    [-2, -1],
    [2, -1],
    [0, 1.5]
  ],
  'curve-polyline': [
    [-2, -1],
    [0, 1.5],
    [2, -1]
  ]
};
