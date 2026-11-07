/** The chart palette, in order. */
export const CHART_PALETTE = ['#bd382a', '#3f6f91', '#b07e27', '#805c79', '#59834d', '#7f2436', '#2b7873', '#a25537']

/**
 * Pie slice colors, shared by the graph on screen and its slide. Categories default to one color (right for bars),
 * but slices of one color can't be told apart, so the palette is used unless the categories were given
 * different colors.
 */
export function pieSliceColors(names: string[], categoryColors: Record<string, string>) {
  const custom = new Set(names.map(name => categoryColors[name])).size > 1
  return names.map((name, index) => (custom ? categoryColors[name] : undefined) ?? CHART_PALETTE[index % CHART_PALETTE.length])
}
