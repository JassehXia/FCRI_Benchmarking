import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell
} from 'recharts'
import { CHART_PALETTE, pieSliceColors } from './pieColors'

export type ChartKind = 'bar' | 'line' | 'pie'
export type ChartPoint = {
  category: string | number
  [metric: string]: any
}

const colors = CHART_PALETTE

function trendValues(data: ChartPoint[], metric: string) {
  const points = data.map((point, index) => ({ x: index, y: Number(point[metric]) })).filter(item => Number.isFinite(item.y))
  if (points.length < 2) return data.map(() => null)
  const n = points.length
  const sumX = points.reduce((acc, point) => acc + point.x, 0)
  const sumY = points.reduce((acc, point) => acc + point.y, 0)
  const sumXY = points.reduce((acc, point) => acc + point.x * point.y, 0)
  const sumXX = points.reduce((acc, point) => acc + point.x * point.x, 0)
  const denominator = n * sumXX - sumX * sumX
  if (denominator === 0) return data.map(() => null)
  const slope = (n * sumXY - sumX * sumY) / denominator
  const intercept = (sumY - slope * sumX) / n
  return data.map((_, index) => intercept + slope * index)
}

export default function ChartView({ kind, data, metrics, colors: metricColors, categoryColors, xAxisLabel, yAxisLabel, xAxisTickAngle = 0, showTrendLine, stackKeys = [], stackColors = {} }: {
  kind: ChartKind
  data: ChartPoint[]
  metrics: string[]
  colors: Record<string, string>
  categoryColors: Record<string, string>
  xAxisLabel: string
  yAxisLabel: string
  xAxisTickAngle?: number
  showTrendLine: boolean
  stackKeys?: string[]
  stackColors?: Record<string, string>
}) {
  const formatValue = (value: any) => {
    if (typeof value !== 'number') return [value, yAxisLabel]
    const metric = metrics[0] || ''
    if (metric.toLowerCase().includes('msrp') || yAxisLabel.toLowerCase().includes('msrp')) {
      return [`$${value.toLocaleString()}`, yAxisLabel]
    }
    if (metric.toLowerCase().includes('weight') || yAxisLabel.toLowerCase().includes('weight')) {
      return [`${value.toLocaleString()} lbs`, yAxisLabel]
    }
    return [value.toLocaleString(), yAxisLabel]
  }

  // Pie: one slice per category for the one chosen data point (a slice of 0 or no value is left out). With no axes,
  // each slice is labeled with its name and share when there are few enough to read; the tooltip always has them.
  if (kind === 'pie') {
    const metric = metrics[0]
    const pieData = data.map(point => ({ name: String(point.category), value: Number(point[metric] ?? 0) })).filter(point => Number.isFinite(point.value) && point.value > 0)
    const labeled = pieData.length <= 12
    const sliceColors = pieSliceColors(pieData.map(point => point.name), categoryColors)
    return <ResponsiveContainer width="100%" height="100%">
      <PieChart margin={{ top: 24, right: 24, bottom: 24, left: 24 }}>
        <Tooltip formatter={(value: any, name: any) => [formatValue(value)[0], name]} />
        <Pie data={pieData} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="72%" paddingAngle={2} isAnimationActive={false}
          label={labeled ? ({ name, percent }: { name?: string, percent?: number }) => `${name} ${(percent ?? 0) < 0.005 ? '<1' : Math.round((percent ?? 0) * 100)}%` : false}
          labelLine={labeled} style={{ fontSize: 11 }}>
          {pieData.map((point, index) => <Cell key={point.name} fill={sliceColors[index]} stroke="#fff" strokeWidth={1.5} />)}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  }

  const Chart = kind === 'line' ? LineChart : BarChart
  const trends = showTrendLine ? Object.fromEntries(metrics.map(metric => [metric, trendValues(data, metric)])) : {}
  const chartData = showTrendLine ? data.map((point, index) => ({ ...point, ...Object.fromEntries(metrics.map(metric => [`${metric}__trend`, trends[metric][index]])) })) : data
  return <ResponsiveContainer width="100%" height="100%">
    <Chart data={chartData} margin={{ top: 20, right: 24, bottom: 72, left: 78 }}>
      <CartesianGrid stroke="#e7e9e6" vertical={false} />
      <XAxis dataKey="category" tickLine={false} axisLine={false} height={xAxisTickAngle ? 86 : 54} tick={{ fill: '#666d67', fontSize: 11, angle: xAxisTickAngle, textAnchor: xAxisTickAngle ? 'end' : 'middle' }} label={{ value: xAxisLabel, position: 'insideBottom', offset: xAxisTickAngle ? -62 : -42, fill: '#666d67', fontSize: 12 }} />
      <YAxis tickLine={false} axisLine={false} tick={{ fill: '#666d67', fontSize: 11 }} width={68} label={{ value: yAxisLabel, angle: -90, position: 'insideLeft', offset: -10, fill: '#666d67', fontSize: 12 }} />
      <Tooltip formatter={formatValue} />
      {metrics.map((metric, index) => kind === 'line'
        ? <Line key={metric} type="monotone" dataKey={metric} name={yAxisLabel || metric} stroke={metricColors[metric] ?? colors[index % colors.length]} strokeWidth={2.5} dot={props => {
          // A category with no value for this measure has no point: drawing one would put it at the top of the chart
          if (props.value == null || !Number.isFinite(Number(props.cy))) return <g key={props.key} />
          const category = String(props.payload?.category ?? '')
          return <circle key={props.key} cx={props.cx} cy={props.cy} r={5} fill={categoryColors[category] ?? metricColors[metric] ?? colors[index % colors.length]} stroke="#fff" strokeWidth={1.5} />
        }} connectNulls />
        : stackKeys.length ? null : <Bar key={metric} dataKey={metric} name={yAxisLabel || metric} fill={metricColors[metric] ?? colors[index % colors.length]} maxBarSize={36} radius={[3, 3, 0, 0]}>
          {data.map(point => <Cell key={String(point.category)} fill={categoryColors[String(point.category)] ?? metricColors[metric] ?? colors[index % colors.length]} />)}
        </Bar>)}
      {kind === 'bar' && stackKeys.map((key, index) => <Bar key={key} dataKey={key} name={key.replace(/^__segment__/, '')} stackId="color" fill={stackColors[key] ?? colors[index % colors.length]} maxBarSize={36} radius={index === stackKeys.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]} />)}
      {kind === 'line' && showTrendLine && metrics.map((metric, index) => <Line key={`${metric}__trend`} type="linear" dataKey={`${metric}__trend`} name={`${yAxisLabel || metric} trend`} stroke={metricColors[metric] ?? colors[index % colors.length]} strokeDasharray="6 4" strokeOpacity={0.55} dot={false} activeDot={false} connectNulls />)}
    </Chart>
  </ResponsiveContainer>
}
