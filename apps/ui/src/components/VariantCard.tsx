import { Trophy, Shield } from 'lucide-react'
import type { Variant } from '../api/client'
import StatusBadge from './StatusBadge'

interface VariantCardProps {
  variant: Variant
}

export default function VariantCard({ variant }: VariantCardProps) {
  const isWinner = variant.status === 'WINNER'
  const ctr = variant.latestMetric?.ctr ?? 0
  const impressions = variant.latestMetric?.impressions ?? 0
  const spend = variant.latestMetric?.spend ?? 0

  return (
    <div
      className={`rounded-xl border bg-white p-5 transition ${
        isWinner ? 'border-amber-400 ring-2 ring-amber-200' : 'border-gray-200'
      }`}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2">
          {variant.isControl && <Shield className="h-4 w-4 text-gray-400" />}
          <h4 className="font-medium text-gray-900">{variant.label}</h4>
        </div>
        <div className="flex items-center gap-2">
          {isWinner && <Trophy className="h-4 w-4 text-amber-500" />}
          <StatusBadge status={variant.status} kind="variant" />
        </div>
      </div>

      <span className="mt-2 inline-block rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">
        {variant.dimension}
      </span>

      {(variant.generatedCopy || variant.generatedCta) && (
        <div className="mt-3 space-y-1 text-sm text-gray-600">
          {variant.generatedCta && <p className="font-medium">{variant.generatedCta}</p>}
          {variant.generatedCopy && <p className="line-clamp-2">{variant.generatedCopy}</p>}
        </div>
      )}

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-gray-100 pt-3">
        <div>
          <p className="text-xs text-gray-400">CTR</p>
          <p className="text-sm font-semibold text-gray-900">{(ctr * 100).toFixed(2)}%</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">Impressions</p>
          <p className="text-sm font-semibold text-gray-900">{impressions.toLocaleString()}</p>
        </div>
        <div>
          <p className="text-xs text-gray-400">Spend</p>
          <p className="text-sm font-semibold text-gray-900">${spend.toFixed(2)}</p>
        </div>
      </div>
    </div>
  )
}
