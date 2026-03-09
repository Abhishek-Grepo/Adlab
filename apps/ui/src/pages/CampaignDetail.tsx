import { useEffect, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Play,
  Pause,
  Wand2,
  RefreshCw,
  Image,
  FileText,
  Download,
  Trophy,
  Shield,
  BarChart3,
  Trash2,
  Archive,
  MoreVertical,
  Send,
  CloudDownload,
  X,
  Film,
  ScanEye,
  Loader2,
  Eye,
  MessageSquareText,
} from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import {
  getCampaign, getCreatives, getVariants, getCampaignMetrics,
  getCampaignReport, launchCampaign, generateVariants, generateVariantsStream, triggerJob,
  simulateMetrics, simulateStats, simulateReport, resetAllData,
  deleteCampaign, pauseCampaign, resumeCampaign, archiveCampaign, deleteVariant, deleteAllVariants,
  pushToPlatformStream, pullRealMetricsStream, getPlatformStatus,
  analyzeCreative, analyzeAllCreativesStream,
  type Campaign, type Creative, type Variant, type CampaignMetrics, type Report,
  type GenerateEvent, type PlatformStatus,
} from '../api/client'
import { supabase } from '../api/supabase'
import StatusBadge from '../components/StatusBadge'
import MetricCard from '../components/MetricCard'
import SparklineChart from '../components/SparklineChart'
import UploadZone from '../components/UploadZone'
import ConfirmDialog from '../components/ConfirmDialog'

type Tab = 'overview' | 'creatives' | 'variants' | 'metrics' | 'report'

const tabsList: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'creatives', label: 'Creatives' },
  { key: 'variants', label: 'Variants' },
  { key: 'metrics', label: 'Metrics' },
  { key: 'report', label: 'Report' },
]

const VARIANT_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16']

function formatBytes(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

export default function CampaignDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('overview')
  const [highlightVariantId, setHighlightVariantId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [creatives, setCreatives] = useState<Creative[]>([])
  const [variants, setVariants] = useState<Variant[]>([])
  const [metrics, setMetrics] = useState<CampaignMetrics | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [generateModalOpen, setGenerateModalOpen] = useState(false)
  const [generateEvents, setGenerateEvents] = useState<GenerateEvent[]>([])
  const [generateDone, setGenerateDone] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string; description: string; confirmLabel: string
    variant: 'danger' | 'warning'; onConfirm: () => Promise<void>
  } | null>(null)

  const loadCampaign = useCallback(async () => {
    if (!id) return
    try {
      const c = await getCampaign(id)
      setCampaign(c)
    } catch { /* ignore */ }
  }, [id])

  const loadCreatives = useCallback(async () => {
    if (!id) return
    try { setCreatives(await getCreatives(id)) } catch { /* ignore */ }
  }, [id])

  const loadVariants = useCallback(async () => {
    if (!id) return
    try { setVariants(await getVariants(id)) } catch { /* ignore */ }
  }, [id])

  const loadMetrics = useCallback(async () => {
    if (!id) return
    try { setMetrics(await getCampaignMetrics(id)) } catch { /* ignore */ }
  }, [id])

  const loadReport = useCallback(async () => {
    if (!id) return
    try { setReport(await getCampaignReport(id)) } catch { /* ignore */ }
  }, [id])

  const handleGenerateStream = useCallback(async (options?: { dimension?: string; count?: number }) => {
    if (!id) return
    setGenerateModalOpen(true)
    setGenerateEvents([])
    setGenerateDone(false)
    try {
      await generateVariantsStream(id, (evt) => {
        setGenerateEvents((prev) => [...prev, evt])
        if (evt.event === 'done') setGenerateDone(true)
      }, options)
    } catch (err) {
      setGenerateEvents((prev) => [
        ...prev,
        { event: 'error', data: { message: `Error: ${err instanceof Error ? err.message : 'Unknown error'}` } },
      ])
      setGenerateDone(true)
    }
    await Promise.all([loadVariants(), loadMetrics()])
  }, [id, loadVariants, loadMetrics])

  const handleAnalyzeAll = useCallback(async () => {
    if (!id) return
    setPlatformModalTitle('Analyzing Creatives')
    setGenerateModalOpen(true)
    setGenerateEvents([])
    setGenerateDone(false)
    try {
      await analyzeAllCreativesStream(id, (evt) => {
        setGenerateEvents((prev) => [...prev, evt])
        if (evt.event === 'done') setGenerateDone(true)
      })
    } catch (err) {
      setGenerateEvents((prev) => [
        ...prev,
        { event: 'error', data: { message: `Error: ${err instanceof Error ? err.message : 'Unknown error'}` } },
      ])
      setGenerateDone(true)
    }
    await loadCreatives()
  }, [id, loadCreatives])

  // Reuse the same modal for platform push and pull actions
  const [platformModalTitle, setPlatformModalTitle] = useState('')

  const handlePushToPlatform = useCallback(async () => {
    if (!id) return
    setPlatformModalTitle('Pushing to Platform')
    setGenerateModalOpen(true)
    setGenerateEvents([])
    setGenerateDone(false)
    try {
      await pushToPlatformStream(id, (evt) => {
        setGenerateEvents((prev) => [...prev, evt])
        if (evt.event === 'done') setGenerateDone(true)
      })
    } catch (err) {
      setGenerateEvents((prev) => [
        ...prev,
        { event: 'error', data: { message: `Error: ${err instanceof Error ? err.message : 'Unknown error'}` } },
      ])
      setGenerateDone(true)
    }
    await Promise.all([loadVariants(), loadMetrics()])
  }, [id, loadVariants, loadMetrics])

  const handlePullRealMetrics = useCallback(async () => {
    if (!id) return
    setPlatformModalTitle('Pulling Real Metrics')
    setGenerateModalOpen(true)
    setGenerateEvents([])
    setGenerateDone(false)
    try {
      await pullRealMetricsStream(id, (evt) => {
        setGenerateEvents((prev) => [...prev, evt])
        if (evt.event === 'done') setGenerateDone(true)
      })
    } catch (err) {
      setGenerateEvents((prev) => [
        ...prev,
        { event: 'error', data: { message: `Error: ${err instanceof Error ? err.message : 'Unknown error'}` } },
      ])
      setGenerateDone(true)
    }
    await Promise.all([loadVariants(), loadMetrics()])
  }, [id, loadVariants, loadMetrics])

  useEffect(() => {
    if (!id) return
    setLoading(true)
    Promise.all([loadCampaign(), loadCreatives(), loadVariants(), loadMetrics(), loadReport()])
      .finally(() => setLoading(false))
  }, [id, loadCampaign, loadCreatives, loadVariants, loadMetrics, loadReport])

  const handleAction = async (action: string, fn: () => Promise<unknown>) => {
    setActionLoading(action)
    try {
      await fn()
      await Promise.all([loadCampaign(), loadVariants(), loadMetrics(), loadReport()])
    } catch { /* ignore */ }
    setActionLoading(null)
  }

  if (loading || !campaign) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-blue-500" />
      </div>
    )
  }

  return (
    <div className="p-8">
      <button
        onClick={() => navigate('/')}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Campaigns
      </button>

      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">{campaign.name}</h1>
            <StatusBadge status={campaign.status} />
          </div>
          <p className="mt-1 text-sm text-gray-500">{campaign.description || 'No description'}</p>
        </div>
        <div className="flex items-center gap-2">
          {campaign.status === 'DRAFT' && (
            <button
              onClick={() => handleAction('launch', () => launchCampaign(id!))}
              disabled={actionLoading !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> Launch
            </button>
          )}
          {campaign.status === 'RUNNING' && (
            <button
              onClick={async () => {
                setActionLoading('pause')
                try { setCampaign(await pauseCampaign(id!)) } catch { /* ignore */ }
                setActionLoading(null)
              }}
              disabled={actionLoading !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
            >
              <Pause className="h-3.5 w-3.5" /> Pause
            </button>
          )}
          {campaign.status === 'PAUSED' && (
            <button
              onClick={async () => {
                setActionLoading('resume')
                try { setCampaign(await resumeCampaign(id!)) } catch { /* ignore */ }
                setActionLoading(null)
              }}
              disabled={actionLoading !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> Resume
            </button>
          )}
          {campaign.status !== 'ARCHIVED' && (
            <button
              onClick={async () => {
                setActionLoading('archive')
                try { setCampaign(await archiveCampaign(id!)) } catch { /* ignore */ }
                setActionLoading(null)
              }}
              disabled={actionLoading !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              <Archive className="h-3.5 w-3.5" /> Archive
            </button>
          )}
          <button
            onClick={() => setConfirmDialog({
              title: 'Delete Campaign',
              description: `This will permanently delete "${campaign.name}" and all its creatives, variants, metrics, and storage files.`,
              confirmLabel: 'Delete Campaign',
              variant: 'danger',
              onConfirm: async () => {
                setActionLoading('delete')
                try { await deleteCampaign(id!); navigate('/') } catch { /* ignore */ }
                setActionLoading(null)
                setConfirmDialog(null)
              },
            })}
            disabled={actionLoading !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      </div>

      <div className="mt-6 border-b border-gray-200">
        <nav className="-mb-px flex gap-6">
          {tabsList.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`border-b-2 pb-3 text-sm font-medium transition ${
                tab === t.key
                  ? 'border-blue-500 text-blue-600'
                  : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-6">
        {tab === 'overview' && (
          <OverviewTab
            campaign={campaign}
            creatives={creatives}
            metrics={metrics}
            variants={variants}
            report={report}
            actionLoading={actionLoading}
            onLaunch={() => handleAction('launch', () => launchCampaign(id!))}
            onPause={() => handleAction('pause', () => triggerJob(id!, 'pause'))}
            onGenerate={handleGenerateStream}
            onPushToPlatform={handlePushToPlatform}
            onPullRealMetrics={handlePullRealMetrics}
            onAnalyzeAll={handleAnalyzeAll}
            onSimulateMetrics={() => handleAction('simulate-metrics', () => simulateMetrics(id!))}
            onRunStats={() => handleAction('run-stats', () => simulateStats(id!))}
            onGenerateReport={() => handleAction('generate-report', () => simulateReport(id!))}
            onViewTab={setTab}
            onResetAll={() => setConfirmDialog({
              title: 'Reset All Data',
              description: 'This will permanently delete ALL campaigns, creatives, variants, metrics, and storage files across the entire workspace.',
              confirmLabel: 'Reset Everything',
              variant: 'danger',
              onConfirm: async () => {
                setActionLoading('reset-all')
                try { await resetAllData(); navigate('/') } catch { /* ignore */ }
                setActionLoading(null)
                setConfirmDialog(null)
              },
            })}
          />
        )}
        {tab === 'creatives' && (
          <CreativesTab campaignId={id!} creatives={creatives} onRefresh={loadCreatives} />
        )}
        {tab === 'variants' && (
          <VariantsTab
            campaignId={id!}
            variants={variants}
            actionLoading={actionLoading}
            onGenerate={handleGenerateStream}
            onRefresh={loadVariants}
            highlightVariantId={highlightVariantId}
            onHighlightClear={() => setHighlightVariantId(null)}
          />
        )}
        {tab === 'metrics' && <MetricsTab variants={variants} metrics={metrics} onNavigateToVariant={(variantId) => { setHighlightVariantId(variantId); setTab('variants') }} />}
        {tab === 'report' && <ReportTab report={report} variants={variants} onNavigateToVariant={(variantId) => { setHighlightVariantId(variantId); setTab('variants') }} />}
      </div>

      {generateModalOpen && (
        <GenerateModal
          title={platformModalTitle || undefined}
          events={generateEvents}
          done={generateDone}
          onClose={() => { setGenerateModalOpen(false); setPlatformModalTitle('') }}
        />
      )}

      <ConfirmDialog
        open={confirmDialog !== null}
        title={confirmDialog?.title ?? ''}
        description={confirmDialog?.description ?? ''}
        confirmLabel={confirmDialog?.confirmLabel ?? 'Confirm'}
        variant={confirmDialog?.variant ?? 'danger'}
        loading={actionLoading !== null}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  )
}

function OverviewTab({
  campaign, creatives, metrics, variants, report, actionLoading,
  onLaunch, onPause, onGenerate, onAnalyzeAll, onPushToPlatform, onPullRealMetrics,
  onSimulateMetrics, onRunStats, onGenerateReport, onResetAll,
  onViewTab,
}: {
  campaign: Campaign; creatives: Creative[]; metrics: CampaignMetrics | null; variants: Variant[]; report: Report | null
  actionLoading: string | null
  onLaunch: () => void; onPause: () => void; onGenerate: () => void; onAnalyzeAll: () => void
  onPushToPlatform: () => void; onPullRealMetrics: () => void
  onSimulateMetrics: () => void; onRunStats: () => void; onGenerateReport: () => void
  onResetAll: () => void
  onViewTab: (tab: Tab) => void
}) {
  const isLivePlatform = campaign.platform === 'META' || campaign.platform === 'GOOGLE'
  const hasMetrics = variants.some(v => v.status === 'ACTIVE' || v.status === 'WINNER' || v.status === 'LOSER')
  const hasStats = variants.some(v => v.status === 'WINNER' || v.status === 'LOSER')
  const hasReport = report !== null
  const analyzedCount = creatives.filter(c => c.visualDescription).length
  const allAnalyzed = creatives.length > 0 && analyzedCount === creatives.length

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h3 className="text-sm font-medium text-gray-500">Campaign Details</h3>
        <div className="mt-4 grid grid-cols-2 gap-y-3 gap-x-8 text-sm md:grid-cols-4">
          <div>
            <p className="text-gray-400">Platform</p>
            <p className="font-medium text-gray-900">{campaign.platform}</p>
          </div>
          <div>
            <p className="text-gray-400">Budget</p>
            <p className="font-medium text-gray-900">{campaign.currency} {campaign.budget.toLocaleString()}</p>
          </div>
          <div>
            <p className="text-gray-400">Test Window</p>
            <p className="font-medium text-gray-900">{campaign.testWindowHrs}h</p>
          </div>
          <div>
            <p className="text-gray-400">Min Impressions</p>
            <p className="font-medium text-gray-900">{(campaign.minImpressions ?? 1000).toLocaleString()}</p>
          </div>
          <div>
            <p className="text-gray-400">Dry Run</p>
            <p className="font-medium text-gray-900">{campaign.dryRun ? 'Yes' : 'No'}</p>
          </div>
          <div>
            <p className="text-gray-400">Created</p>
            <p className="font-medium text-gray-900">{new Date(campaign.createdAt).toLocaleDateString()}</p>
          </div>
        </div>
      </div>

      {/* Step 1: Generate */}
      <div className={`rounded-xl border bg-white p-5 ${variants.length > 0 ? 'border-emerald-200' : 'border-gray-200'}`}>
        <div className="flex items-center gap-2 mb-3">
          {variants.length > 0 && <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100"><svg className="h-3 w-3 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg></div>}
          <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400">Step 1 — Generate</h4>
        </div>
        {variants.length > 0 ? (
          <div className="flex items-center gap-2 text-sm text-emerald-600">
            <span className="font-medium">{variants.length} variant{variants.length !== 1 ? 's' : ''} generated</span>
            <span className="text-gray-400">— manage in Variants tab</span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <ActionButton icon={Wand2} label="Generate Variants" loading={actionLoading === 'generate'} onClick={onGenerate} variant="primary" />
          </div>
        )}
      </div>

      {/* Analyze Creatives (optional but improves variant quality) */}
      {creatives.length > 0 && (
        <div className={`rounded-xl border bg-white p-5 ${allAnalyzed ? 'border-emerald-200' : 'border-purple-200'}`}>
          <div className="flex items-center gap-2 mb-3">
            {allAnalyzed ? (
              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100"><svg className="h-3 w-3 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg></div>
            ) : (
              <ScanEye className="h-4 w-4 text-purple-500" />
            )}
            <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400">Analyze Creatives</h4>
            <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">optional</span>
          </div>
          {allAnalyzed ? (
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <span className="font-medium">{analyzedCount}/{creatives.length} creatives analyzed</span>
              <span className="text-gray-400">— vision + transcript data used for variant generation</span>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">
                Run Claude Vision on images and extract video transcripts. This gives variant generation rich context about what's <em>in</em> your creatives.
                {analyzedCount > 0 && <span className="ml-1 text-purple-600 font-medium">{analyzedCount}/{creatives.length} done</span>}
              </p>
              <ActionButton icon={ScanEye} label={analyzedCount > 0 ? `Analyze Remaining (${creatives.length - analyzedCount})` : 'Analyze All Creatives'} loading={actionLoading === 'analyze'} onClick={onAnalyzeAll} variant="primary" />
            </div>
          )}
        </div>
      )}

      {/* Step 2: Metrics — two paths */}
      <div className={`rounded-xl border bg-white p-5 ${hasMetrics ? 'border-emerald-200' : 'border-gray-200'}`}>
        <div className="flex items-center gap-2 mb-3">
          {hasMetrics && <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100"><svg className="h-3 w-3 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg></div>}
          <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400">Step 2 — Metrics</h4>
        </div>
        {hasMetrics ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <span className="font-medium">Metrics collected</span>
              <span className="text-gray-400">— view in Metrics tab</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionButton icon={BarChart3} label="View Metrics" loading={false} onClick={() => onViewTab('metrics')} variant="primary" />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50/50 p-4">
                <p className="text-xs font-medium text-gray-500 mb-2">Re-simulate (mock data)</p>
                <ActionButton icon={RefreshCw} label="Re-simulate Metrics" loading={actionLoading === 'simulate-metrics'} onClick={onSimulateMetrics} />
              </div>
              {isLivePlatform && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
                  <p className="text-xs font-medium text-gray-500 mb-2">Live Platform ({campaign.platform})</p>
                  <ActionButton icon={CloudDownload} label="Pull Latest Metrics" loading={actionLoading === 'pull'} onClick={onPullRealMetrics} />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50/50 p-4">
              <p className="text-xs font-medium text-gray-500 mb-2">Simulation (mock data)</p>
              <ActionButton icon={RefreshCw} label="Simulate Metrics" loading={actionLoading === 'simulate-metrics'} onClick={onSimulateMetrics} />
            </div>
            <div className={`rounded-lg border p-4 ${isLivePlatform ? 'border-blue-200 bg-blue-50/50' : 'border-dashed border-gray-300 bg-gray-50/50'}`}>
              <p className="text-xs font-medium text-gray-500 mb-2">
                Live Platform ({campaign.platform})
                {!isLivePlatform && <span className="ml-1 text-gray-400">— set platform to META or GOOGLE</span>}
              </p>
              <div className="flex flex-wrap gap-2">
                <ActionButton icon={Send} label="Push to Platform" loading={actionLoading === 'push'} onClick={onPushToPlatform} />
                <ActionButton icon={CloudDownload} label="Pull Real Metrics" loading={actionLoading === 'pull'} onClick={onPullRealMetrics} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Step 3: Analyze */}
      <div className={`rounded-xl border bg-white p-5 ${hasReport ? 'border-emerald-200' : 'border-gray-200'}`}>
        <div className="flex items-center gap-2 mb-3">
          {hasReport && <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100"><svg className="h-3 w-3 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg></div>}
          <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400">Step 3 — Analyze</h4>
        </div>
        {hasReport ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <span className="font-medium">
                {hasStats && report?.winner ? `Winner: ${report.winner}` : 'Analysis complete'}
              </span>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton icon={BarChart3} label="View Stats" loading={false} onClick={() => onViewTab('metrics')} variant="primary" />
              <ActionButton icon={FileText} label="View Report" loading={false} onClick={() => onViewTab('report')} variant="primary" />
              <ActionButton icon={BarChart3} label="Re-run Stats" loading={actionLoading === 'run-stats'} onClick={onRunStats} />
              <ActionButton icon={FileText} label="Regenerate Report" loading={actionLoading === 'generate-report'} onClick={onGenerateReport} />
            </div>
          </div>
        ) : hasStats ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <span className="font-medium">Stats complete</span>
              <span className="text-gray-400">— generate a report next</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <ActionButton icon={BarChart3} label="View Stats" loading={false} onClick={() => onViewTab('metrics')} variant="primary" />
              <ActionButton icon={FileText} label="Generate Report" loading={actionLoading === 'generate-report'} onClick={onGenerateReport} variant="primary" />
              <ActionButton icon={BarChart3} label="Re-run Stats" loading={actionLoading === 'run-stats'} onClick={onRunStats} />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <ActionButton icon={BarChart3} label="Run Stats" loading={actionLoading === 'run-stats'} onClick={onRunStats} />
            <ActionButton icon={FileText} label="Generate Report" loading={actionLoading === 'generate-report'} onClick={onGenerateReport} />
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-3">
        {campaign.status === 'DRAFT' && (
          <ActionButton icon={Play} label="Launch" loading={actionLoading === 'launch'} onClick={onLaunch} variant="primary" />
        )}
        {campaign.status === 'RUNNING' && (
          <ActionButton icon={Pause} label="Pause" loading={actionLoading === 'pause'} onClick={onPause} />
        )}
        <div className="ml-auto">
          <ActionButton icon={Trash2} label="Reset All Data" loading={actionLoading === 'reset-all'} onClick={onResetAll} variant="danger" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <MetricCard label="Total Variants" value={variants.length} />
        <MetricCard label="Total Impressions" value={metrics?.total_impressions?.toLocaleString() ?? '0'} />
        <MetricCard label="Total Spend" value={`${campaign.currency} ${(metrics?.total_spend ?? 0).toFixed(2)}`} />
        <MetricCard label="Avg CTR" value={`${((metrics?.avg_ctr ?? 0) * 100).toFixed(2)}%`} />
      </div>
    </div>
  )
}

function ActionButton({ icon: Icon, label, loading, onClick, variant = 'secondary' }: {
  icon: typeof Play; label: string; loading: boolean; onClick: () => void; variant?: 'primary' | 'secondary' | 'danger'
}) {
  const base = variant === 'primary'
    ? 'bg-blue-600 text-white hover:bg-blue-700'
    : variant === 'danger'
    ? 'border border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
    : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
  return (
    <button onClick={onClick} disabled={loading}
      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${base}`}>
      <Icon className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      {loading ? `${label}...` : label}
    </button>
  )
}

function GenerateModal({ title, events, done, onClose }: {
  title?: string; events: GenerateEvent[]; done: boolean; onClose: () => void
}) {
  const logRef = useCallback((node: HTMLDivElement | null) => {
    if (node) node.scrollTop = node.scrollHeight
  }, [events.length])

  const lastProgress = events.filter(e => e.data.total_creatives).at(-1)
  const current = lastProgress?.data.creative_index ?? 0
  const total = lastProgress?.data.total_creatives ?? 0
  const progressPct = total > 0 ? Math.round((current / total) * 100) : 0

  const doneEvent = events.find(e => e.event === 'done')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="mx-4 w-full max-w-lg rounded-2xl border border-gray-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${done ? 'bg-emerald-100' : 'bg-blue-100'}`}>
              <Wand2 className={`h-4 w-4 ${done ? 'text-emerald-600' : 'text-blue-600 animate-pulse'}`} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                {done ? (title ? `${title} — Complete` : 'Generation Complete') : (title || 'Generating Variants')}
              </h2>
              {!done && total > 0 && (
                <p className="text-xs text-gray-500">Creative {current} of {total}</p>
              )}
            </div>
          </div>
          {done && (
            <button onClick={onClose} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          )}
        </div>

        {/* Progress bar */}
        {!done && total > 0 && (
          <div className="px-6 pt-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Event log */}
        <div ref={logRef} className="max-h-72 overflow-y-auto px-6 py-4">
          <div className="space-y-2">
            {events.map((evt, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <div className="mt-1 flex-shrink-0">
                  {evt.event === 'done' ? (
                    <div className="h-4 w-4 rounded-full bg-emerald-500 flex items-center justify-center">
                      <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                    </div>
                  ) : evt.data.error ? (
                    <div className="h-4 w-4 rounded-full bg-amber-500 flex items-center justify-center">
                      <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M12 9v2m0 4h.01" /></svg>
                    </div>
                  ) : evt.event === 'error' ? (
                    <div className="h-4 w-4 rounded-full bg-red-500 flex items-center justify-center">
                      <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" /></svg>
                    </div>
                  ) : evt.data.step === 'claude_done' ? (
                    <div className="h-4 w-4 rounded-full bg-blue-500 flex items-center justify-center">
                      <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                    </div>
                  ) : (
                    <div className="h-4 w-4 rounded-full border-2 border-gray-300 border-t-blue-500 animate-spin" />
                  )}
                </div>
                <p className={`text-sm leading-5 ${
                  evt.event === 'done' ? 'font-medium text-emerald-700' :
                  evt.event === 'error' ? 'text-red-600' :
                  evt.data.error ? 'text-amber-600' :
                  'text-gray-600'
                }`}>
                  {evt.data.message}
                </p>
              </div>
            ))}
            {!done && events.length === 0 && (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <div className="h-4 w-4 rounded-full border-2 border-gray-300 border-t-blue-500 animate-spin" />
                Connecting...
              </div>
            )}
          </div>
        </div>

        {/* Summary footer */}
        {doneEvent && (
          <div className="border-t border-gray-100 px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex gap-4 text-sm">
                <span className="text-gray-500">
                  Controls: <span className="font-medium text-gray-900">{doneEvent.data.controls_created}</span>
                </span>
                <span className="text-gray-500">
                  Variants: <span className="font-medium text-gray-900">{doneEvent.data.test_variants_created}</span>
                </span>
                {doneEvent.data.used_claude && (
                  <span className="rounded bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-600">Claude AI</span>
                )}
              </div>
              <button onClick={onClose}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function getCreativeUrl(c: Creative): string | null {
  // Try Supabase Storage public URL first (most reliable)
  if (c.storagePath) {
    const { data } = supabase.storage.from('creatives').getPublicUrl(c.storagePath)
    if (data?.publicUrl) return data.publicUrl
  }
  // Fallback to original URL from metadata (may be expired CDN link)
  const meta = c.metadata as Record<string, unknown> | null
  if (meta?.originalUrl && typeof meta.originalUrl === 'string') return meta.originalUrl
  return null
}

function CreativePreview({ creative, full = false }: { creative: Creative; full?: boolean }) {
  const [failed, setFailed] = useState(false)
  const url = getCreativeUrl(creative)

  if (!url || failed) {
    return (
      <div className={`flex items-center justify-center rounded-lg bg-gray-100 ${full ? 'min-h-[200px]' : 'aspect-video'}`}>
        <Image className="h-8 w-8 text-gray-300" />
      </div>
    )
  }

  if (creative.assetType === 'VIDEO') {
    return (
      <video
        src={url}
        className={full
          ? 'w-full max-h-[60vh] rounded-lg bg-gray-100 object-contain'
          : 'aspect-video w-full rounded-lg bg-gray-100 object-cover'}
        muted={!full}
        controls={full}
        playsInline
        autoPlay={full}
        onError={() => setFailed(true)}
        {...(!full && {
          onMouseEnter: (e: React.MouseEvent<HTMLVideoElement>) => (e.target as HTMLVideoElement).play().catch(() => {}),
          onMouseLeave: (e: React.MouseEvent<HTMLVideoElement>) => { const v = e.target as HTMLVideoElement; v.pause(); v.currentTime = 0 },
        })}
      />
    )
  }

  return (
    <img
      src={url}
      alt={creative.fileName}
      className={full
        ? 'w-full max-h-[60vh] rounded-lg bg-gray-100 object-contain'
        : 'aspect-video w-full rounded-lg bg-gray-100 object-cover'}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

function CreativesTab({ campaignId, creatives, onRefresh }: {
  campaignId: string; creatives: Creative[]; onRefresh: () => void
}) {
  const [selected, setSelected] = useState<Creative | null>(null)
  const [analyzing, setAnalyzing] = useState<string | null>(null)
  const [analyzingAll, setAnalyzingAll] = useState(false)
  const [analyzeEvents, setAnalyzeEvents] = useState<GenerateEvent[]>([])

  const hasUnanalyzed = creatives.some(c => !c.visualDescription)

  const handleAnalyzeOne = async (e: React.MouseEvent, creative: Creative) => {
    e.stopPropagation()
    setAnalyzing(creative.id)
    try {
      const result = await analyzeCreative(creative.id)
      // Update local state
      if (selected?.id === creative.id) {
        setSelected({ ...selected, visualDescription: result.visualDescription, transcript: result.transcript })
      }
      onRefresh()
    } catch (err) {
      console.error('Analyze failed:', err)
    } finally {
      setAnalyzing(null)
    }
  }

  const handleAnalyzeAll = async () => {
    setAnalyzingAll(true)
    setAnalyzeEvents([])
    try {
      await analyzeAllCreativesStream(campaignId, (evt) => {
        setAnalyzeEvents(prev => [...prev, evt])
      })
      onRefresh()
    } catch (err) {
      console.error('Analyze all failed:', err)
    } finally {
      setAnalyzingAll(false)
    }
  }

  return (
    <div className="space-y-6">
      <UploadZone campaignId={campaignId} onUploadComplete={onRefresh} />

      {/* Analyze All button */}
      {creatives.length > 0 && hasUnanalyzed && (
        <div className="flex items-center gap-3">
          <button
            onClick={handleAnalyzeAll}
            disabled={analyzingAll}
            className="inline-flex items-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-medium text-white hover:bg-purple-700 disabled:opacity-50"
          >
            {analyzingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanEye className="h-4 w-4" />}
            {analyzingAll ? 'Analyzing...' : 'Analyze All Creatives'}
          </button>
          <span className="text-xs text-gray-400">Vision + transcript analysis via Claude</span>
        </div>
      )}

      {/* Analyze progress */}
      {analyzingAll && analyzeEvents.length > 0 && (
        <div className="rounded-lg border border-purple-200 bg-purple-50/50 p-4 space-y-1 max-h-40 overflow-y-auto">
          {analyzeEvents.map((evt, i) => (
            <p key={i} className={`text-xs ${evt.data?.error ? 'text-red-600' : 'text-gray-600'}`}>
              {evt.data?.message}
            </p>
          ))}
        </div>
      )}

      {creatives.length === 0 ? (
        <div className="flex flex-col items-center py-12 text-center">
          <Image className="h-10 w-10 text-gray-300" />
          <p className="mt-3 text-sm text-gray-500">No creatives uploaded yet.</p>
          <p className="text-xs text-gray-400">Upload a ZIP file containing your ad creatives.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {creatives.map((c) => (
            <div key={c.id}
              onClick={() => setSelected(c)}
              className="group cursor-pointer rounded-xl border border-gray-200 bg-white p-4 transition hover:shadow-md hover:border-blue-200">
              <CreativePreview creative={c} />
              <p className="mt-3 truncate text-sm font-medium text-gray-900">{c.fileName}</p>

              {/* Copy text preview */}
              {c.copyText && (
                <p className="mt-2 line-clamp-2 text-xs text-gray-600 leading-relaxed">{c.copyText}</p>
              )}

              {/* CTA pill */}
              {c.ctaText && (
                <span className="mt-2 inline-block rounded-md bg-blue-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">{c.ctaText}</span>
              )}

              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-xs font-medium text-blue-600">{c.assetType}</span>
                {c.width && c.height && <span className="text-xs text-gray-400">{c.width}x{c.height}</span>}
                {c.durationSec && (
                  <span className="flex items-center gap-0.5 text-xs text-gray-400">
                    <Film className="h-3 w-3" /> {c.durationSec}s
                  </span>
                )}
                <span className="text-xs text-gray-400">{formatBytes(c.fileSize)}</span>
              </div>

              {/* Analysis status badge */}
              <div className="mt-2">
                {c.visualDescription ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                    <Eye className="h-3 w-3" /> Analyzed
                  </span>
                ) : (
                  <button
                    onClick={(e) => handleAnalyzeOne(e, c)}
                    disabled={analyzing === c.id}
                    className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-medium text-purple-600 hover:bg-purple-100 disabled:opacity-50"
                  >
                    {analyzing === c.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ScanEye className="h-3 w-3" />}
                    {analyzing === c.id ? 'Analyzing...' : 'Analyze'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Detail modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setSelected(null)}>
          <div className="mx-4 w-full max-w-2xl rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="text-base font-semibold text-gray-900 truncate pr-4">{selected.fileName}</h2>
              <div className="flex items-center gap-2">
                {!selected.visualDescription && (
                  <button
                    onClick={(e) => handleAnalyzeOne(e, selected)}
                    disabled={analyzing === selected.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-purple-700 disabled:opacity-50"
                  >
                    {analyzing === selected.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanEye className="h-3.5 w-3.5" />}
                    {analyzing === selected.id ? 'Analyzing...' : 'Analyze'}
                  </button>
                )}
                <button onClick={() => setSelected(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* Preview */}
              <div className="rounded-lg overflow-hidden bg-gray-50 flex items-center justify-center">
                <CreativePreview creative={selected} full />
              </div>

              {/* Metadata grid */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Type</p>
                  <p className="mt-0.5 text-sm font-medium text-gray-900">{selected.assetType}</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Size</p>
                  <p className="mt-0.5 text-sm font-medium text-gray-900">{formatBytes(selected.fileSize)}</p>
                </div>
                {selected.width && selected.height && (
                  <div>
                    <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Dimensions</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-900">{selected.width} x {selected.height}</p>
                  </div>
                )}
                {selected.durationSec && (
                  <div>
                    <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Duration</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-900">{selected.durationSec}s</p>
                  </div>
                )}
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">MIME</p>
                  <p className="mt-0.5 text-sm font-medium text-gray-900">{selected.mimeType}</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Uploaded</p>
                  <p className="mt-0.5 text-sm font-medium text-gray-900">{new Date(selected.createdAt).toLocaleDateString()}</p>
                </div>
              </div>

              {/* Visual Description */}
              {selected.visualDescription && (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <Eye className="h-3.5 w-3.5 text-purple-500" />
                    <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Visual Analysis</p>
                  </div>
                  <div className="rounded-lg bg-purple-50/50 border border-purple-100 p-4">
                    <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{selected.visualDescription}</p>
                  </div>
                </div>
              )}

              {/* Transcript */}
              {selected.transcript && (
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <MessageSquareText className="h-3.5 w-3.5 text-blue-500" />
                    <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">Audio Transcript</p>
                  </div>
                  <div className="rounded-lg bg-blue-50/50 border border-blue-100 p-4">
                    <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{selected.transcript}</p>
                  </div>
                </div>
              )}

              {/* Copy text */}
              {selected.copyText && (
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-1">Ad Copy</p>
                  <div className="rounded-lg bg-gray-50 p-4">
                    <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{selected.copyText}</p>
                  </div>
                </div>
              )}

              {/* CTA */}
              {selected.ctaText && (
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-1">Call to Action</p>
                  <span className="inline-block rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white">{selected.ctaText}</span>
                </div>
              )}

              {/* Extra metadata */}
              {selected.metadata && Object.keys(selected.metadata).length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-1">Metadata</p>
                  <div className="rounded-lg bg-gray-50 p-4">
                    <pre className="text-xs text-gray-600 whitespace-pre-wrap">{JSON.stringify(selected.metadata, null, 2)}</pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const DIMENSIONS = ['COPY', 'VISUAL_BRIEF', 'AUDIENCE_ANGLE', 'CTA', 'TONE'] as const

function VariantsTab({ campaignId, variants, actionLoading, onGenerate, onRefresh, highlightVariantId, onHighlightClear }: {
  campaignId: string; variants: Variant[]; actionLoading: string | null
  onGenerate: (options?: { dimension?: string; count?: number }) => void; onRefresh: () => void
  highlightVariantId?: string | null; onHighlightClear?: () => void
}) {
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deletingAll, setDeletingAll] = useState(false)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)
  const [genCount, setGenCount] = useState(3)
  const [genDimension, setGenDimension] = useState<string>('COPY')
  const [showGenConfirm, setShowGenConfirm] = useState(false)
  const [genMode, setGenMode] = useState<'add' | 'replace' | null>(null)

  const handleDeleteOne = async (variantId: string) => {
    setDeleting(variantId)
    try {
      await deleteVariant(variantId)
      onRefresh()
    } catch (e) {
      console.error('Failed to delete variant', e)
    } finally {
      setDeleting(null)
    }
  }

  const handleDeleteAll = async () => {
    setDeletingAll(true)
    try {
      await deleteAllVariants(campaignId)
      onRefresh()
    } catch (e) {
      console.error('Failed to delete all variants', e)
    } finally {
      setDeletingAll(false)
      setConfirmDeleteAll(false)
    }
  }

  const hasVariants = variants.length > 0

  const handleGenClick = () => {
    if (hasVariants) {
      setShowGenConfirm(true)
      setGenMode(null)
    } else {
      onGenerate({ dimension: genDimension, count: genCount })
    }
  }

  const handleGenConfirm = async (mode: 'add' | 'replace') => {
    setGenMode(mode)
    if (mode === 'replace') {
      try {
        await deleteAllVariants(campaignId)
        onRefresh()
      } catch (e) {
        console.error('Failed to delete variants', e)
      }
    }
    setShowGenConfirm(false)
    setGenMode(null)
    onGenerate({ dimension: genDimension, count: genCount })
  }

  const generateConfig = (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-4">Generate Variants</h4>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Dimension</label>
          <select
            value={genDimension}
            onChange={(e) => setGenDimension(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          >
            {DIMENSIONS.map((d) => (
              <option key={d} value={d}>{d.replace(/_/g, ' ')}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Variants per creative</label>
          <input
            type="number"
            min={1}
            max={20}
            value={genCount}
            onChange={(e) => setGenCount(Math.max(1, Math.min(20, Number(e.target.value))))}
            className="w-20 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>
        <button
          onClick={handleGenClick}
          disabled={actionLoading === 'generate'}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition"
        >
          <Wand2 className={`h-4 w-4 ${actionLoading === 'generate' ? 'animate-spin' : ''}`} />
          {actionLoading === 'generate' ? 'Generating...' : `Generate ${genCount} Variant${genCount !== 1 ? 's' : ''}`}
        </button>
      </div>
      <p className="mt-2 text-xs text-gray-400">Generates {genCount} variant{genCount !== 1 ? 's' : ''} for every creative in this campaign.</p>

      {/* Confirm dialog when variants already exist */}
      {showGenConfirm && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-medium text-amber-800">
            {variants.length} variant{variants.length !== 1 ? 's' : ''} already exist{variants.length === 1 ? 's' : ''}. What would you like to do?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => handleGenConfirm('add')}
              disabled={genMode !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 transition"
            >
              {genMode === 'add' ? 'Adding...' : 'Add on top of existing'}
            </button>
            <button
              onClick={() => handleGenConfirm('replace')}
              disabled={genMode !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 transition"
            >
              <Trash2 className="h-3 w-3" />
              {genMode === 'replace' ? 'Replacing...' : 'Delete existing & create new'}
            </button>
            <button
              onClick={() => setShowGenConfirm(false)}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )

  if (variants.length === 0) {
    return (
      <div className="space-y-8">
        {generateConfig}
        <div className="flex flex-col items-center py-12 text-center">
          <Wand2 className="h-10 w-10 text-gray-300" />
          <h3 className="mt-4 text-lg font-medium text-gray-900">No variants yet</h3>
          <p className="mt-1 text-sm text-gray-500">Configure above and generate variants from your uploaded creatives.</p>
        </div>
      </div>
    )
  }

  // Group variants by creative
  const grouped = variants.reduce<Record<string, Variant[]>>((acc, v) => {
    const key = v.creativeId || 'unknown'
    if (!acc[key]) acc[key] = []
    acc[key].push(v)
    return acc
  }, {})

  return (
    <div className="space-y-6">
      {/* Generate config */}
      {generateConfig}

      {/* Top bar: count + delete all */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-500">{variants.length} variant{variants.length !== 1 ? 's' : ''}</p>
        {!confirmDeleteAll ? (
          <button
            onClick={() => setConfirmDeleteAll(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-100 transition"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete All Variants
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-red-600">Delete all {variants.length} variants?</span>
            <button
              onClick={handleDeleteAll}
              disabled={deletingAll}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 transition"
            >
              {deletingAll ? 'Deleting...' : 'Confirm'}
            </button>
            <button
              onClick={() => setConfirmDeleteAll(false)}
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 transition"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {Object.entries(grouped).map(([creativeId, group]) => {
        const control = group.find(v => v.isControl)
        const creativeName = (control?.label ?? group[0]?.label ?? '').replace(/^Control — /, '')

        return (
          <div key={creativeId}>
            <h3 className="mb-3 text-sm font-semibold text-gray-500 uppercase tracking-wider">{creativeName}</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {group.map((v) => {
                const m = v.latestMetric
                const isWinner = v.status === 'WINNER'
                const isLoser = v.status === 'LOSER'
                const isDeleting = deleting === v.id
                const isHighlighted = v.id === highlightVariantId
                const borderColor = isHighlighted
                  ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-300'
                  : v.isControl
                  ? 'border-blue-200 bg-blue-50/30'
                  : isWinner
                  ? 'border-amber-300 bg-amber-50/30'
                  : isLoser
                  ? 'border-red-200 bg-red-50/20'
                  : 'border-gray-200 bg-white'

                return (
                  <div
                    key={v.id}
                    ref={isHighlighted ? (el) => {
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        setTimeout(() => onHighlightClear?.(), 2000)
                      }
                    } : undefined}
                    className={`relative rounded-xl border ${borderColor} p-5 flex flex-col gap-3 transition hover:shadow-md ${isDeleting ? 'opacity-50' : ''}`}
                  >
                    {/* Delete button */}
                    <button
                      onClick={() => handleDeleteOne(v.id)}
                      disabled={isDeleting}
                      className="absolute top-3 right-3 rounded-lg p-1 text-gray-300 hover:bg-red-50 hover:text-red-500 transition opacity-0 group-hover:opacity-100"
                      style={{ opacity: undefined }}
                      title="Delete variant"
                      onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                      onMouseLeave={(e) => (e.currentTarget.style.opacity = '')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>

                    {/* Header: Label + badges */}
                    <div className="flex items-start justify-between gap-2 pr-6">
                      <div className="flex items-center gap-2 min-w-0">
                        {v.isControl && <Shield className="h-4 w-4 shrink-0 text-blue-500" />}
                        {isWinner && <Trophy className="h-4 w-4 shrink-0 text-amber-500" />}
                        <span className="font-semibold text-gray-900 truncate">{v.label}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">{v.dimension}</span>
                        <StatusBadge status={v.status} kind="variant" />
                      </div>
                    </div>

                    {/* Copy */}
                    <div className="space-y-2">
                      {v.generatedCopy && (
                        <div>
                          <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-0.5">Ad Copy</p>
                          <p className="text-sm text-gray-700 leading-relaxed">{v.generatedCopy}</p>
                        </div>
                      )}
                      {v.generatedCta && (
                        <div>
                          <p className="text-[11px] font-medium text-gray-400 uppercase tracking-wider mb-0.5">CTA</p>
                          <span className="inline-block rounded-md bg-blue-600 px-3 py-1 text-xs font-semibold text-white">{v.generatedCta}</span>
                        </div>
                      )}
                    </div>

                    {/* Tone + Audience */}
                    {(v.toneDescription || v.audienceAngle) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                        {v.toneDescription && (
                          <span><span className="font-medium text-gray-400">Tone:</span> {v.toneDescription}</span>
                        )}
                        {v.audienceAngle && (
                          <span><span className="font-medium text-gray-400">Audience:</span> {v.audienceAngle}</span>
                        )}
                      </div>
                    )}

                    {/* Metrics row */}
                    {m && (
                      <div className="mt-auto grid grid-cols-4 gap-2 rounded-lg bg-gray-50 p-3 text-center">
                        <div>
                          <p className="text-[10px] font-medium text-gray-400 uppercase">CTR</p>
                          <p className="text-sm font-semibold text-gray-900">{(m.ctr * 100).toFixed(2)}%</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-medium text-gray-400 uppercase">Impr.</p>
                          <p className="text-sm font-semibold text-gray-900">{m.impressions.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-medium text-gray-400 uppercase">Clicks</p>
                          <p className="text-sm font-semibold text-gray-900">{m.clicks.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-medium text-gray-400 uppercase">Spend</p>
                          <p className="text-sm font-semibold text-gray-900">${m.spend.toFixed(2)}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function VariantHoverCard({ variant, children, onNavigate }: {
  variant: Variant; children: React.ReactNode; onNavigate: (id: string) => void
}) {
  const [show, setShow] = useState(false)
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const timeoutRef = useState<ReturnType<typeof setTimeout> | null>(null)
  const m = variant.latestMetric

  const handleEnter = (e: React.MouseEvent) => {
    if (timeoutRef[0]) clearTimeout(timeoutRef[0])
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setPos({ x: rect.left + rect.width / 2, y: rect.top })
    timeoutRef[0] = setTimeout(() => setShow(true), 300)
  }

  const handleLeave = () => {
    if (timeoutRef[0]) clearTimeout(timeoutRef[0])
    timeoutRef[0] = setTimeout(() => setShow(false), 150)
  }

  return (
    <div className="relative inline-block" onMouseEnter={handleEnter} onMouseLeave={handleLeave}>
      <div onClick={() => onNavigate(variant.id)} className="cursor-pointer">
        {children}
      </div>
      {show && (
        <div
          className="fixed z-50 w-72 rounded-xl border border-gray-200 bg-white p-4 shadow-xl"
          style={{ left: pos.x, top: pos.y, transform: 'translate(-50%, -100%) translateY(-8px)' }}
          onMouseEnter={() => { if (timeoutRef[0]) clearTimeout(timeoutRef[0]) }}
          onMouseLeave={handleLeave}
        >
          <div className="flex items-center gap-2 mb-2">
            {variant.isControl && <Shield className="h-3.5 w-3.5 text-blue-500" />}
            {variant.status === 'WINNER' && <Trophy className="h-3.5 w-3.5 text-amber-500" />}
            <span className="font-semibold text-sm text-gray-900 truncate">{variant.label}</span>
          </div>
          <div className="flex items-center gap-1.5 mb-3">
            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">{variant.dimension}</span>
            <StatusBadge status={variant.status} kind="variant" />
          </div>
          {variant.generatedCopy && (
            <p className="text-xs text-gray-600 line-clamp-2 mb-2">{variant.generatedCopy}</p>
          )}
          {variant.generatedCta && (
            <span className="inline-block rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white mb-2">{variant.generatedCta}</span>
          )}
          {m && (
            <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-gray-50 p-2 text-center">
              <div>
                <p className="text-[9px] font-medium text-gray-400 uppercase">CTR</p>
                <p className="text-xs font-semibold text-gray-900">{(m.ctr * 100).toFixed(2)}%</p>
              </div>
              <div>
                <p className="text-[9px] font-medium text-gray-400 uppercase">Impr.</p>
                <p className="text-xs font-semibold text-gray-900">{m.impressions.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[9px] font-medium text-gray-400 uppercase">Clicks</p>
                <p className="text-xs font-semibold text-gray-900">{m.clicks.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[9px] font-medium text-gray-400 uppercase">Spend</p>
                <p className="text-xs font-semibold text-gray-900">${m.spend.toFixed(2)}</p>
              </div>
            </div>
          )}
          <p className="mt-2 text-[10px] text-blue-500 font-medium">Click to view in Variants tab</p>
        </div>
      )}
    </div>
  )
}

function MetricsTab({ variants, metrics, onNavigateToVariant }: {
  variants: Variant[]; metrics: CampaignMetrics | null; onNavigateToVariant: (variantId: string) => void
}) {
  if (variants.length === 0) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <BarChart3 className="h-10 w-10 text-gray-300" />
        <p className="mt-3 text-sm text-gray-500">No metrics data yet.</p>
      </div>
    )
  }

  const withMetrics = variants.filter(v => v.latestMetric)

  const ctrData = withMetrics.map((v, i) => ({
    name: v.label, ctr: +((v.latestMetric?.ctr ?? 0) * 100).toFixed(2),
    fill: VARIANT_COLORS[i % VARIANT_COLORS.length], variantId: v.id,
  }))

  const spendData = withMetrics.map((v, i) => ({
    name: v.label, spend: +(v.latestMetric?.spend ?? 0).toFixed(2),
    fill: VARIANT_COLORS[i % VARIANT_COLORS.length], variantId: v.id,
  }))

  const sparklines = withMetrics.map((v) => {
    const baseCtr = (v.latestMetric?.ctr ?? 0) * 100
    const pts = Array.from({ length: 10 }, (_, i) => ({
      t: i, ctr: Math.max(0, baseCtr + (Math.random() - 0.5) * 2),
    }))
    return { variant: v, data: pts }
  })

  const handleBarClick = (data: Record<string, unknown>) => {
    const variantId = data.variantId as string
    if (variantId) onNavigateToVariant(variantId)
  }

  const CustomBarTooltip = ({ active, payload }: { active?: boolean; payload?: Array<{ payload: Record<string, unknown>; value: number; dataKey: string }> }) => {
    if (!active || !payload?.length) return null
    const entry = payload[0]
    const variantId = entry.payload.variantId as string
    const v = withMetrics.find(v => v.id === variantId)
    if (!v) return null
    const m = v.latestMetric
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
        <p className="font-semibold text-sm text-gray-900 mb-1">{v.label}</p>
        {v.generatedCopy && <p className="text-xs text-gray-500 line-clamp-1 mb-2 max-w-[200px]">{v.generatedCopy}</p>}
        {m && (
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
            <span className="text-gray-400">CTR</span><span className="font-medium text-gray-900">{(m.ctr * 100).toFixed(2)}%</span>
            <span className="text-gray-400">Impressions</span><span className="font-medium text-gray-900">{m.impressions.toLocaleString()}</span>
            <span className="text-gray-400">Clicks</span><span className="font-medium text-gray-900">{m.clicks.toLocaleString()}</span>
            <span className="text-gray-400">Spend</span><span className="font-medium text-gray-900">${m.spend.toFixed(2)}</span>
          </div>
        )}
        <p className="mt-1.5 text-[10px] text-blue-500 font-medium">Click bar to view variant</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard label="Best CTR" value={metrics?.best_ctr ? `${(metrics.best_ctr.value * 100).toFixed(2)}%` : '—'} subtitle={metrics?.best_ctr?.variant_label} trend="up" />
        <MetricCard label="Best ROAS" value={metrics?.best_roas ? `${metrics.best_roas.value.toFixed(2)}x` : '—'} subtitle={metrics?.best_roas?.variant_label} trend="up" />
        <MetricCard label="Most Impressions" value={metrics?.most_impressions?.value?.toLocaleString() ?? '—'} subtitle={metrics?.most_impressions?.variant_label} />
      </div>

      {sparklines.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h3 className="text-sm font-medium text-gray-700">CTR Trend by Variant</h3>
          <div className="mt-4 space-y-3">
            {sparklines.map(({ variant: v, data }, i) => (
              <div key={v.id} className="flex items-center gap-4">
                <VariantHoverCard variant={v} onNavigate={onNavigateToVariant}>
                  <span className="w-28 truncate text-sm font-medium text-gray-700 hover:text-blue-600 transition">{v.label}</span>
                </VariantHoverCard>
                <SparklineChart data={data} dataKey="ctr" color={VARIANT_COLORS[i % VARIANT_COLORS.length]} width={160} height={32} />
                <span className="text-sm text-gray-500">{((v.latestMetric?.ctr ?? 0) * 100).toFixed(2)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {ctrData.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h3 className="mb-4 text-sm font-medium text-gray-700">CTR by Variant (%)</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={ctrData} className="cursor-pointer">
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip content={<CustomBarTooltip />} />
              <Bar dataKey="ctr" radius={[4, 4, 0, 0]} fill="#3b82f6" onClick={handleBarClick} className="cursor-pointer" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {spendData.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h3 className="mb-4 text-sm font-medium text-gray-700">Spend by Variant ($)</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={spendData} className="cursor-pointer">
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip content={<CustomBarTooltip />} />
              <Bar dataKey="spend" radius={[4, 4, 0, 0]} fill="#3b82f6" onClick={handleBarClick} className="cursor-pointer" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

function ReportTab({ report, variants, onNavigateToVariant }: { report: Report | null; variants: Variant[]; onNavigateToVariant: (variantId: string) => void }) {
  if (!report) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <FileText className="h-10 w-10 text-gray-300" />
        <h3 className="mt-4 text-lg font-medium text-gray-900">No report yet</h3>
        <p className="mt-1 text-sm text-gray-500">Run Stats then Generate Report from the Overview tab.</p>
      </div>
    )
  }

  // Sort variant results: winner first, then by CTR descending
  const sortedResults = [...report.variantResults].sort((a, b) => {
    if (a.variantId === report.winnerVariantId) return -1
    if (b.variantId === report.winnerVariantId) return 1
    return b.ctr - a.ctr
  })

  // Find the control's avg CTR for comparison
  const controlResults = report.variantResults.filter(v => v.isControl)
  const avgControlCtr = controlResults.length > 0
    ? controlResults.reduce((sum, v) => sum + v.ctr, 0) / controlResults.length
    : 0

  return (
    <div className="space-y-6">
      {/* Winner banner */}
      {report.significant && report.winner && (
        <div className="rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-yellow-50 p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-amber-100">
              <Trophy className="h-6 w-6 text-amber-600" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-amber-600">Winner</p>
              <h3
                className="mt-1 text-xl font-bold text-gray-900 cursor-pointer hover:text-blue-600 hover:underline transition"
                onClick={() => report.winnerVariantId && onNavigateToVariant(report.winnerVariantId)}
              >{report.winner}</h3>
              <div className="mt-2 flex flex-wrap gap-4 text-sm">
                <span className="text-emerald-600 font-semibold">+{(report.lift * 100).toFixed(1)}% lift vs control</span>
                <span className="text-gray-500">{(report.confidence * 100).toFixed(1)}% confidence</span>
                <span className="text-gray-500">p = {report.p_value?.toFixed(4) ?? '—'}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {!report.significant && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gray-100">
              <BarChart3 className="h-6 w-6 text-gray-400" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-gray-500">No Clear Winner</p>
              <h3 className="mt-1 text-lg font-semibold text-gray-700">Results are not statistically significant</h3>
              <p className="mt-1 text-sm text-gray-500">p = {report.p_value?.toFixed(4) ?? '—'} (needs &lt; 0.05). Consider running the test longer.</p>
            </div>
          </div>
        </div>
      )}

      {/* Stats summary */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-4">Statistical Summary</h3>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          <div>
            <p className="text-[11px] font-medium text-gray-400 uppercase">Method</p>
            <p className="mt-0.5 text-sm font-medium text-gray-900">Chi-squared</p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-400 uppercase">Chi2</p>
            <p className="mt-0.5 text-sm font-medium text-gray-900">{report.chi2?.toFixed(2) ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-400 uppercase">p-value</p>
            <p className="mt-0.5 text-sm font-medium text-gray-900">{report.p_value?.toFixed(4) ?? '—'}</p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-400 uppercase">Confidence</p>
            <p className="mt-0.5 text-sm font-medium text-gray-900">{(report.confidence * 100).toFixed(1)}%</p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-400 uppercase">Significant</p>
            <p className={`mt-0.5 text-sm font-medium ${report.significant ? 'text-emerald-600' : 'text-red-500'}`}>
              {report.significant ? 'Yes' : 'No'}
            </p>
          </div>
        </div>
      </div>

      {/* Variant performance cards */}
      {sortedResults.length > 0 && (
        <div className="rounded-xl border border-gray-200 bg-white p-6">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-4">
            Variant Performance ({sortedResults.length} variants)
          </h3>
          <div className="space-y-3">
            {sortedResults.map((vr) => {
              const isWinner = vr.variantId === report.winnerVariantId
              const matchedVariant = variants.find(v => v.id === vr.variantId)
              const liftVsControl = avgControlCtr > 0
                ? ((vr.ctr - avgControlCtr) / avgControlCtr * 100)
                : 0
              const maxCtr = Math.max(...sortedResults.map(r => r.ctr), 1)
              const barWidth = Math.max(5, (vr.ctr / maxCtr) * 100)

              return (
                <div
                  key={vr.variantId}
                  onClick={() => onNavigateToVariant(vr.variantId)}
                  className={`rounded-lg border p-4 transition cursor-pointer hover:shadow-md ${
                    isWinner
                      ? 'border-amber-200 bg-amber-50/40'
                      : vr.isControl
                      ? 'border-blue-200 bg-blue-50/30'
                      : 'border-gray-100 bg-white hover:border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 min-w-0">
                      {isWinner && <Trophy className="h-4 w-4 shrink-0 text-amber-500" />}
                      {vr.isControl && <Shield className="h-4 w-4 shrink-0 text-blue-500" />}
                      <span className="font-medium text-gray-900 truncate hover:text-blue-600">{vr.label}</span>
                      {vr.isControl && <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">CONTROL</span>}
                      {isWinner && <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">WINNER</span>}
                    </div>
                    <div className="flex items-center gap-4 shrink-0 text-sm">
                      <span className="text-gray-500">{vr.impressions.toLocaleString()} impr.</span>
                      <span className="text-gray-500">{vr.clicks.toLocaleString()} clicks</span>
                      <span className="font-semibold text-gray-900">{vr.ctr.toFixed(2)}% CTR</span>
                      {!vr.isControl && (
                        <span className={`text-xs font-medium ${liftVsControl >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                          {liftVsControl >= 0 ? '+' : ''}{liftVsControl.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </div>
                  {/* CTR bar */}
                  <div className="mt-2 h-2 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isWinner ? 'bg-amber-400' : vr.isControl ? 'bg-blue-400' : 'bg-gray-300'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  {/* Show variant copy if available */}
                  {matchedVariant?.generatedCopy && (
                    <p className="mt-2 text-xs text-gray-500 line-clamp-1">{matchedVariant.generatedCopy}</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Recommendation */}
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-3">Recommendation</h3>
        {report.significant && report.winner ? (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4">
            <p className="text-sm text-emerald-800">
              Scale the winning variant <span className="font-semibold">"{report.winner}"</span> to full budget.
              The {(report.lift * 100).toFixed(1)}% lift is statistically significant, indicating a real performance difference.
            </p>
          </div>
        ) : (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-4">
            <p className="text-sm text-amber-800">
              Consider running the test longer to accumulate more data, or try bolder creative variations to produce a clearer signal.
            </p>
          </div>
        )}
      </div>

      <div className="flex gap-3">
        <button className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Download className="h-4 w-4" /> Export PDF
        </button>
        <button className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>
    </div>
  )
}
