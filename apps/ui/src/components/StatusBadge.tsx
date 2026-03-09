const campaignColors: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-700',
  RUNNING: 'bg-emerald-100 text-emerald-700',
  PAUSED: 'bg-yellow-100 text-yellow-700',
  COMPLETED: 'bg-blue-100 text-blue-700',
  ARCHIVED: 'bg-red-100 text-red-700',
}

const variantColors: Record<string, string> = {
  PENDING: 'bg-gray-100 text-gray-700',
  ACTIVE: 'bg-emerald-100 text-emerald-700',
  WINNER: 'bg-amber-100 text-amber-700',
  LOSER: 'bg-red-100 text-red-700',
  PAUSED: 'bg-yellow-100 text-yellow-700',
}

interface StatusBadgeProps {
  status: string
  kind?: 'campaign' | 'variant'
}

export default function StatusBadge({ status, kind = 'campaign' }: StatusBadgeProps) {
  const map = kind === 'variant' ? variantColors : campaignColors
  const cls = map[status] ?? 'bg-gray-100 text-gray-600'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>
      {status}
    </span>
  )
}
