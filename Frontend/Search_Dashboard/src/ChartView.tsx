import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

type ChartKind = 'bar' | 'line' | 'pie'
type ChartPoint = Record<string, string | number>

const colors = ['#bd382a', '#3f6f91', '#b07e27', '#805c79', '#59834d', '#7f2436']

function trendValues(data: ChartPoint[], metric: string) {
  const values = data.flatMap((point, index) => typeof point[metric] === 'number' ? [{ index, value: Number(point[metric]) }] : [])
  if (values.length < 2) return data.map(() => undefined)
  const meanX = values.reduce((sum, point) => sum + point.index, 0) / values.length
  const meanY = values.reduce((sum, point) => sum + point.value, 0) / values.length
  const variance = values.reduce((sum, point) => sum + (point.index - meanX) ** 2, 0)
  const slope = values.reduce((sum, point) => sum + (point.index - meanX) * (point.value - meanY), 0) / variance
  const intercept = meanY - slope * meanX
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
    const metric = metrics[0] ?? ''
    if (metric === 'msrp') return [`$${Math.round(value).toLocaleString()}`, yAxisLabel]
    if (metric === '__count') return [`${value} trims`, yAxisLabel]
    if (metric.startsWith('dr_') || metric.startsWith('as_') || metric.startsWith('fr_') || metric.startsWith('mid_') || metric.startsWith('rr_')) {
      return [`${Math.round(value)}%`, yAxisLabel]
    }
    return [Number.isInteger(value) ? value : value.toFixed(1), yAxisLabel]
  }

  if (kind === 'pie') {
    const metric = metrics[0]
    const pieData = data.map(point => ({ name: String(point.category), value: Number(point[metric] ?? 0) })).filter(point => point.value > 0)
    return <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Tooltip formatter={formatValue} />
        <Pie data={pieData} dataKey="value" nameKey="name" innerRadius="48%" outerRadius="76%" paddingAngle={3}>
          {pieData.map((point, index) => <Cell key={point.name} fill={categoryColors[point.name] ?? colors[index % colors.length]} />)}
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
          const category = String(props.payload?.category ?? '')
          return <circle cx={props.cx} cy={props.cy} r={5} fill={categoryColors[category] ?? metricColors[metric] ?? colors[index % colors.length]} stroke="#fff" strokeWidth={1.5} />
        }} connectNulls />
        : stackKeys.length ? null : <Bar key={metric} dataKey={metric} name={yAxisLabel || metric} fill={metricColors[metric] ?? colors[index % colors.length]} maxBarSize={36} radius={[3, 3, 0, 0]}>
          {data.map(point => <Cell key={String(point.category)} fill={categoryColors[String(point.category)] ?? metricColors[metric] ?? colors[index % colors.length]} />)}
        </Bar>)}
      {kind === 'bar' && stackKeys.map((key, index) => <Bar key={key} dataKey={key} name={key.replace(/^__segment__/, '')} stackId="color" fill={stackColors[key] ?? colors[index % colors.length]} maxBarSize={36} radius={index === stackKeys.length - 1 ? [3, 3, 0, 0] : [0, 0, 0, 0]} />)}
      {kind === 'line' && showTrendLine && metrics.map((metric, index) => <Line key={`${metric}__trend`} type="linear" dataKey={`${metric}__trend`} name={`${yAxisLabel || metric} trend`} stroke={metricColors[metric] ?? colors[index % colors.length]} strokeDasharray="6 4" strokeOpacity={0.55} dot={false} activeDot={false} connectNulls />)}
    </Chart>
  </ResponsiveContainer>
}