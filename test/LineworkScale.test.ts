import { describe, expect, it } from 'vitest';
import { scaleLineworkSpec } from '../src/adapters/openlayers/style/scaleLinework.js';
import { InvalidArgumentError } from '../src/core/errors.js';
import type { LineworkSpec } from '../src/core/style/types.js';

describe('Callout Linework visual scale', () => {
  it('scales every CSS length without mutating the canonical StyleSpec', () => {
    const source: LineworkSpec = {
      contour: { kind: 'open' },
      tracks: [{ offset: -3, stroke: { color: '#000000', width: 2, lineDash: [8, 6], lineDashOffset: -1, miterLimit: 7 } }],
      casing: { color: '#ffff00', type: 'inner', width: 4 },
      caps: {
        start: {
          glyph: {
            primitives: [
              {
                type: 'group',
                primitives: [
                  { type: 'segment', from: [-2, -4], to: [2, 4], stroke: { color: '#000000', width: 2, miterLimit: 5 } },
                  { type: 'circle', center: [1, -1], radius: 3, stroke: { color: '#000000', width: 1 } },
                  {
                    type: 'polygon',
                    points: [
                      [0, 0],
                      [-5, -2],
                      [-5, 2]
                    ],
                    fill: { type: 'solid', color: '#000000' }
                  }
                ]
              }
            ]
          }
        }
      },
      decorations: [
        {
          placement: { kind: 'repeat', spacing: 40, phase: -5 },
          sequence: [{ primitives: [{ type: 'circle', center: [0, 2], radius: 2, fill: { type: 'solid', color: '#000000' } }] }],
          cutoutPadding: 3
        }
      ],
      inlineText: {
        text: '路径',
        placement: { kind: 'repeat', spacing: 80, phase: 10 },
        fontFamily: 'sans-serif',
        fontSize: 12,
        fontWeight: 'normal',
        fontStyle: 'normal',
        fill: { type: 'solid', color: '#000000' },
        stroke: { color: '#ffffff', width: 2, miterLimit: 4 },
        backgroundPadding: 2,
        gapPadding: 6
      }
    };

    const scaled = scaleLineworkSpec(source, 2);

    expect(scaled.tracks[0]).toEqual({
      offset: -6,
      stroke: { color: '#000000', width: 4, lineDash: [16, 12], lineDashOffset: -2, miterLimit: 7 }
    });
    expect(scaled.casing).toEqual({ color: '#ffff00', type: 'inner', width: 8 });
    expect(scaled.caps?.start?.glyph.primitives[0]).toEqual({
      type: 'group',
      primitives: [
        { type: 'segment', from: [-4, -8], to: [4, 8], stroke: { color: '#000000', width: 4, miterLimit: 5 } },
        { type: 'circle', center: [2, -2], radius: 6, stroke: { color: '#000000', width: 2 } },
        {
          type: 'polygon',
          points: [
            [0, 0],
            [-10, -4],
            [-10, 4]
          ],
          fill: { type: 'solid', color: '#000000' }
        }
      ]
    });
    expect(scaled.decorations?.[0]).toEqual({
      placement: { kind: 'repeat', spacing: 80, phase: -10 },
      sequence: [{ primitives: [{ type: 'circle', center: [0, 4], radius: 4, fill: { type: 'solid', color: '#000000' } }] }],
      cutoutPadding: 6
    });
    expect(scaled.inlineText).toMatchObject({
      placement: { kind: 'repeat', spacing: 160, phase: 20 },
      fontSize: 24,
      stroke: { width: 4, miterLimit: 4 },
      backgroundPadding: 4,
      gapPadding: 12
    });
    expect(source.tracks[0]).toMatchObject({ offset: -3, stroke: { width: 2, lineDash: [8, 6], lineDashOffset: -1 } });
    expect(source.inlineText).toMatchObject({ fontSize: 12, backgroundPadding: 2, gapPadding: 6 });
    expect(scaleLineworkSpec(source, 1)).toBe(source);
  });

  it('scales implicit one-pixel Stroke widths and rejects invalid or overflowing scales', () => {
    const source: LineworkSpec = {
      tracks: [{ offset: 0, stroke: { color: '#000000' } }],
      caps: {
        start: {
          glyph: { primitives: [{ type: 'segment', from: [0, 0], to: [2, 0], stroke: { color: '#000000' } }] }
        }
      }
    };

    const scaled = scaleLineworkSpec(source, 0.5);
    expect(scaled.tracks[0]?.stroke.width).toBe(0.5);
    const primitive = scaled.caps?.start?.glyph.primitives[0];
    expect(primitive?.type).toBe('segment');
    if (primitive?.type !== 'segment') throw new Error('missing segment fixture');
    expect(primitive.stroke.width).toBe(0.5);
    expect(source.tracks[0]?.stroke.width).toBeUndefined();

    for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => scaleLineworkSpec(source, scale)).toThrow(InvalidArgumentError);
    }
    expect(() => scaleLineworkSpec({ tracks: [{ offset: Number.MAX_VALUE, stroke: {} }] }, 2)).toThrow(InvalidArgumentError);
  });
});
