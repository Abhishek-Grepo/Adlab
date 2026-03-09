import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Layers } from 'lucide-react'
import { getCampaigns, type Campaign } from '../api/client'
import StatusBadge from '../components/StatusBadge'

export default function CampaignList() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getCampaigns()
      .then(setCampaigns)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return (
    <div className="p-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Campaigns</h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage your A/B testing campaigns
          </p>
        </div>
        <Link
          to="/campaigns/new"
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          New Campaign
        </Link>
      </div>

      {loading ? (
        <div className="mt-16 flex justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-blue-500" />
        </div>
      ) : campaigns.length === 0 ? (
        <div className="mt-16 flex flex-col items-center text-center">
          <div className="rounded-full bg-gray-100 p-4">
            <Layers className="h-8 w-8 text-gray-400" />
          </div>
          <h3 className="mt-4 text-lg font-medium text-gray-900">No campaigns yet</h3>
          <p className="mt-1 text-sm text-gray-500">
            Create your first campaign to start testing ad creatives.
          </p>
          <Link
            to="/campaigns/new"
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            New Campaign
          </Link>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {campaigns.map((c) => (
            <Link
              key={c.id}
              to={`/campaigns/${c.id}`}
              className="group rounded-xl border border-gray-200 bg-white p-5 transition hover:border-gray-300 hover:shadow-sm"
            >
              <div className="flex items-start justify-between">
                <h3 className="font-semibold text-gray-900 group-hover:text-blue-600">
                  {c.name}
                </h3>
                <StatusBadge status={c.status} />
              </div>

              <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                {c.description || 'No description'}
              </p>

              <div className="mt-4 flex items-center gap-4 text-xs text-gray-400">
                <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600">
                  {c.platform}
                </span>
                <span>
                  {c.currency} {c.budget.toLocaleString()}
                </span>
                {c._count && (
                  <span>{c._count.variants} variants</span>
                )}
              </div>

              <p className="mt-3 text-xs text-gray-400">
                Created {new Date(c.createdAt).toLocaleDateString()}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
