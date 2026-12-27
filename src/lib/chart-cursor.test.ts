import { describe, expect, it } from 'vitest'
import { nearestChartIndex } from './chart-cursor'

describe('chart cursor', () => {
  it('selects the nearest bar center across a wide range', () => {
    expect(nearestChartIndex(0, 31, 'centers')).toBe(0)
    expect(nearestChartIndex(0.5, 31, 'centers')).toBe(15)
    expect(nearestChartIndex(1, 31, 'centers')).toBe(30)
  })
  it('clamps a drag outside the plot to the end points', () => {
    expect(nearestChartIndex(-0.2, 4, 'endpoints')).toBe(0)
    expect(nearestChartIndex(0.33, 4, 'endpoints')).toBe(1)
    expect(nearestChartIndex(1.2, 4, 'endpoints')).toBe(3)
    expect(nearestChartIndex(0.5, 1, 'endpoints')).toBe(0)
  })
})
