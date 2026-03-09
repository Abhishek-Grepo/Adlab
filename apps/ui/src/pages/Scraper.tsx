import { useState, useEffect, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Search, Trash2, Plus, Loader2, Image, Video, FileText, ArrowRight } from 'lucide-react'
import { scrapeAds, getCampaigns, type ScrapeResult, type ScrapedAd, type Campaign } from '../api/client'

export default function Scraper() {
  const [urls, setUrls] = useState<string[]>([''])
  const [campaignId, setCampaignId] = useState<string>('')
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [scraping, setScraping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ScrapeResult | null>(null)

  useEffect(() => {
    getCampaigns().then(setCampaigns).catch(() => {})
  }, [])

  const addUrl = () => {
    if (urls.length < 10) setUrls([...urls, ''])
  }

  const removeUrl = (index: number) => {
    setUrls(urls.filter((_, i) => i !== index))
  }

  const updateUrl = (index: number, value: string) => {
    const updated = [...urls]
    updated[index] = value
    setUrls(updated)
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const validUrls = urls.map((u) => u.trim()).filter(Boolean)
    if (validUrls.length === 0) {
      setError('Enter at least one URL')
      return
    }
    setScraping(true)
    setError(null)
    setResult(null)
    try {
      const data = await scrapeAds(validUrls, campaignId || undefined)
      setResult(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Scraping failed')
    } finally {
      setScraping(false)
    }
  }

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold text-gray-900">Ad Library Scraper</h1>
      <p className="mt-1 text-sm text-gray-500">
        Paste up to 10 Meta Ad Library URLs to scrape ad creatives automatically.
      </p>

      <form onSubmit={onSubmit} className="mt-8 max-w-3xl space-y-6">
        {/* URL inputs */}
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            Ad Library URLs ({urls.length}/10)
          </label>
          {urls.map((url, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="url"
                value={url}
                onChange={(e) => updateUrl(i, e.target.value)}
                placeholder="https://www.facebook.com/ads/library/?active_status=active&ad_type=all&q=..."
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {urls.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeUrl(i)}
                  className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {urls.length < 10 && (
            <button
              type="button"
              onClick={addUrl}
              className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add another URL
            </button>
          )}
        </div>

        {/* Optional campaign selector */}
        <div>
          <label className="block text-sm font-medium text-gray-700">
            Auto-attach to Campaign (optional)
          </label>
          <select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="">— None (scrape only) —</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-400">
            If selected, scraped creatives will be added directly to this campaign.
          </p>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        <button
          type="submit"
          disabled={scraping}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-blue-700 disabled:opacity-50"
        >
          {scraping ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Scraping... (this may take a minute)
            </>
          ) : (
            <>
              <Search className="h-4 w-4" />
              Start Scraping
            </>
          )}
        </button>
      </form>

      {/* Results */}
      {result && (
        <div className="mt-10 max-w-3xl">
          <div className="rounded-xl border border-gray-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-gray-900">Scrape Results</h2>

            <div className="mt-4 grid grid-cols-3 gap-4">
              <div className="rounded-lg bg-gray-50 p-4 text-center">
                <p className="text-2xl font-bold text-gray-900">{result.total_ads}</p>
                <p className="text-xs text-gray-500">Ads Found</p>
              </div>
              <div className="rounded-lg bg-blue-50 p-4 text-center">
                <p className="text-2xl font-bold text-blue-700">{result.total_images}</p>
                <p className="text-xs text-gray-500">Images</p>
              </div>
              <div className="rounded-lg bg-purple-50 p-4 text-center">
                <p className="text-2xl font-bold text-purple-700">{result.total_videos}</p>
                <p className="text-xs text-gray-500">Videos</p>
              </div>
            </div>

            {campaignId && result.total_ads > 0 && (
              <div className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-700">
                Creatives have been added to your campaign.{' '}
                <Link
                  to={`/campaigns/${campaignId}`}
                  className="inline-flex items-center gap-1 font-medium underline"
                >
                  View Campaign <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            )}

            {/* Ad cards */}
            {result.ads.length > 0 && (
              <div className="mt-6 space-y-4">
                <h3 className="text-sm font-medium text-gray-700">Scraped Ads</h3>
                {result.ads.map((ad, i) => (
                  <AdCard key={i} ad={ad} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function AdCard({ ad }: { ad: ScrapedAd }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50 p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-gray-900">
            {ad.advertiser || 'Unknown Advertiser'}
          </p>
          <p className="mt-0.5 text-xs text-gray-400">
            Source: {new URL(ad.source_url).hostname}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-500">
          {ad.images.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <Image className="h-3.5 w-3.5" />
              {ad.images.length}
            </span>
          )}
          {ad.videos.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <Video className="h-3.5 w-3.5" />
              {ad.videos.length}
            </span>
          )}
        </div>
      </div>

      {ad.body_copy && (
        <p className="mt-2 line-clamp-3 text-sm text-gray-600">{ad.body_copy}</p>
      )}

      {ad.cta_text && (
        <span className="mt-2 inline-block rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
          {ad.cta_text}
        </span>
      )}

      {/* Thumbnail previews for image URLs */}
      {ad.image_urls.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {ad.image_urls.slice(0, 4).map((url, j) => (
            <img
              key={j}
              src={url}
              alt={`Ad asset ${j}`}
              className="h-20 w-20 flex-shrink-0 rounded-md border border-gray-200 object-cover"
              onError={(e) => {
                ;(e.target as HTMLImageElement).style.display = 'none'
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
