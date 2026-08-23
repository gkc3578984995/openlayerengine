import { cloneCoreState } from '../../core/common/clone.js';
import type { ShapeLegendProfile, ShapeState, ShapeType } from '../../core/shape/types.js';

interface BuiltinLegendDefinition {
  readonly label: string;
  readonly state: ShapeState;
}

const definitions = {
  point: { label: '点', state: { type: 'point', controlPoints: [[0, 0]] } },
  polyline: {
    label: '折线',
    state: {
      type: 'polyline',
      controlPoints: [
        [0, 0],
        [2, 2],
        [4, 0]
      ]
    }
  },
  polygon: {
    label: '多边形',
    state: {
      type: 'polygon',
      controlPoints: [
        [0, 0],
        [4, 0],
        [3, 3],
        [1, 3]
      ]
    }
  },
  circle: { label: '圆', state: { type: 'circle', center: [0, 0], radius: 2 } },
  ellipse: {
    label: '椭圆',
    state: {
      type: 'ellipse',
      controlPoints: [
        [0, 0],
        [4, 2.6]
      ]
    }
  },
  callout: {
    label: '文本标注框',
    state: { type: 'callout', anchor: [-32, -20], center: [0, 0], size: [48, 24], referenceResolution: 1 }
  },
  'rectangle-flag': {
    label: '矩形旗',
    state: { type: 'rectangle-flag', poleBase: [0, 0], size: [48, 64], referenceResolution: 1 }
  },
  'triangle-flag': {
    label: '三角旗',
    state: { type: 'triangle-flag', poleBase: [0, 0], size: [48, 64], referenceResolution: 1 }
  },
  'attack-arrow': {
    label: '进攻箭头',
    state: {
      type: 'attack-arrow',
      controlPoints: [
        [0, 0],
        [1.4, 0],
        [2.4, 2.2],
        [4.4, 3]
      ]
    }
  },
  'tailed-attack-arrow': {
    label: '燕尾进攻箭头',
    state: {
      type: 'tailed-attack-arrow',
      controlPoints: [
        [0, 0],
        [1.4, 0],
        [2.4, 2.2],
        [4.4, 3]
      ]
    }
  },
  'fine-arrow': {
    label: '细箭头',
    state: {
      type: 'fine-arrow',
      controlPoints: [
        [0, 0],
        [4, 3]
      ]
    }
  },
  'tailed-squad-combat-arrow': {
    label: '燕尾战斗箭头',
    state: {
      type: 'tailed-squad-combat-arrow',
      controlPoints: [
        [0, 0],
        [4, 3]
      ]
    }
  },
  'assault-direction-arrow': {
    label: '突击方向箭头',
    state: {
      type: 'assault-direction-arrow',
      controlPoints: [
        [0, 0],
        [4, 3]
      ]
    }
  },
  'double-arrow': {
    label: '双箭头',
    state: {
      type: 'double-arrow',
      controlPoints: [
        [0, 0],
        [4, 0],
        [3, 3],
        [1, 3],
        [2, 0]
      ]
    }
  },
  rectangle: {
    label: '矩形',
    state: {
      type: 'rectangle',
      controlPoints: [
        [0, 0],
        [4, 3]
      ]
    }
  },
  triangle: {
    label: '三角形',
    state: {
      type: 'triangle',
      controlPoints: [
        [0, 0],
        [4, 0],
        [2, 3]
      ]
    }
  },
  'equilateral-triangle': {
    label: '等边三角形',
    state: {
      type: 'equilateral-triangle',
      controlPoints: [
        [0, 0],
        [4, 0]
      ]
    }
  },
  'assemble-polygon': {
    label: '集结地',
    state: {
      type: 'assemble-polygon',
      controlPoints: [
        [0, 0],
        [2, 3],
        [4, 0]
      ]
    }
  },
  'closed-curve-polygon': {
    label: '闭合曲面',
    state: {
      type: 'closed-curve-polygon',
      controlPoints: [
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 3]
      ]
    }
  },
  sector: {
    label: '扇形',
    state: {
      type: 'sector',
      controlPoints: [
        [0, 0],
        [4, 0],
        [0, 4]
      ]
    }
  },
  'lune-polygon': {
    label: '弓形面',
    state: {
      type: 'lune-polygon',
      controlPoints: [
        [0, 0],
        [4, 0],
        [2, 3]
      ]
    }
  },
  'lune-polyline': {
    label: '圆弧线',
    state: {
      type: 'lune-polyline',
      controlPoints: [
        [0, 0],
        [4, 0],
        [2, 3]
      ]
    }
  },
  'curve-polyline': {
    label: '曲线',
    state: {
      type: 'curve-polyline',
      controlPoints: [
        [0, 0],
        [2, 3],
        [4, 0]
      ]
    }
  }
} as const satisfies Record<ShapeType, BuiltinLegendDefinition>;

/** 内置 Shape 共用的规范图例 profile，Record 保证新增 ShapeType 时必须同步补齐。 */
export function builtinShapeLegendProfile<T extends ShapeType>(type: T): ShapeLegendProfile<ShapeState<T>> {
  const definition = definitions[type];
  return Object.freeze({
    label: definition.label,
    createSampleState: () => cloneCoreState(definition.state) as ShapeState<T>
  });
}
