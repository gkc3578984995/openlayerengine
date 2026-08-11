import { describe, expect, it } from 'vitest';
import { basicShapeDefinitions } from '../src/builtins/shapes/basic.js';
import { plotShapeDefinitions } from '../src/builtins/shapes/plot/index.js';
import { ShapeRegistry } from '../src/core/shape/ShapeRegistry.js';
import { shapePathContours, shapeTypes } from '../src/core/shape/types.js';

describe('内置 Shape 图例 profile', () => {
  it('为全部 ShapeType 提供可重复创建、完整且可渲染的规范状态', () => {
    const registry = new ShapeRegistry([...basicShapeDefinitions, ...plotShapeDefinitions]);
    expect(registry.types()).toEqual(shapeTypes);

    for (const type of shapeTypes) {
      const definition = registry.get(type);
      const profile = definition.legend;
      expect(profile?.label.length, type).toBeGreaterThan(0);
      const first = profile!.createSampleState();
      const second = profile!.createSampleState();
      expect(second).not.toBe(first);
      const normalized = definition.normalize(first as never);
      expect(definition.isComplete(normalized as never), type).toBe(true);
      expect(definition.toRenderGeometry(normalized as never).type, type).toMatch(/point|polyline|polygon|circle/u);
      expect(definition.pathContour, type).toBe(shapePathContours[type]);
    }
  });
});
