import { LineChart, Line, ResponsiveContainer } from 'recharts'

interface SparklineChartProps {
  data: Record<string, unknown>[]
  dataKey: string
  color?: string
  width?: number
  height?: number
}

export default function SparklineChart({
  data,
  dataKey,
  color = '#3b82f6',
  width = 120,
  height = 40,
}: SparklineChartProps) {
  return (
    <div style={{ width, height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <Line
            type="monotone"
            dataKey={dataKey}
            stroke={color}
            strokeWidth={1.5}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
