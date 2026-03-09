import axios from 'axios'
import { supabase } from './supabase'

const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' },
})

/* ---------- Types ---------- */

export interface Campaign {
  id: string
  name: string
  description: string | null
  platform: 'META' | 'GOOGLE' | 'MOCK'
  budget: number
  currency: string
  status: 'DRAFT' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED'
  testWindowHrs: number
  minImpressions: number
  dryRun: boolean
  createdAt: string
  updatedAt: string
  startedAt: string | null
  completedAt: string | null
  workspaceId: string
  creatives?: Creative[]
  _count?: { creatives: number; variants: number }
}

export interface Creative {
  id: string
  campaignId: string
  fileName: string
  fileSize: number
  assetType: 'IMAGE' | 'VIDEO' | 'CAROUSEL' | 'COPY'
  mimeType: string
  storagePath: string
  width: number | null
  height: number | null
  durationSec: number | null
  copyText: string | null
  ctaText: string | null
  visualDescription: string | null
  transcript: string | null
  metadata: Record<string, unknown>
  createdAt: string
}

export interface Variant {
  id: string
  campaignId: string
  creativeId: string
  label: string
  dimension: string
  isControl: boolean
  status: 'PENDING' | 'ACTIVE' | 'WINNER' | 'LOSER' | 'PAUSED'
  generatedCopy: string | null
  generatedCta: string | null
  generatedVisualBrief: string | null
  audienceAngle: string | null
  toneDescription: string | null
  platformAdId: string | null
  platform: string | null
  budgetShare: number
  createdAt: string
  updatedAt: string
  latestMetric?: {
    ctr: number
    impressions: number
    clicks: number
    spend: number
    roas: number | null
  }
}

export interface Metric {
  id: string
  variantId: string
  platform: string
  pulledAt: string
  impressions: number
  clicks: number
  spend: number
  conversions: number
  ctr: number
  cpm: number
  cpc: number | null
  roas: number | null
  convRate: number | null
}

export interface Snapshot {
  id: string
  variantId: string
  snapshotAt: string
  impressions: number
  clicks: number
  spend: number
  ctr: number
}

export interface CampaignMetrics {
  total_variants: number
  total_impressions: number
  total_spend: number
  avg_ctr: number
  best_ctr: { variant_label: string; value: number } | null
  best_roas: { variant_label: string; value: number } | null
  most_impressions: { variant_label: string; value: number } | null
  variants: Variant[]
}

export interface Job {
  id: string
  campaignId: string
  type: string
  status: string
  scheduledAt: string
  startedAt: string | null
  completedAt: string | null
}

export interface ReportVariantResult {
  variantId: string
  label: string
  isControl: boolean
  impressions: number
  clicks: number
  ctr: number
}

export interface Report {
  winner: string | null
  winnerVariantId: string | null
  confidence: number
  lift: number
  p_value: number | null
  chi2: number | null
  significant: boolean
  narrative: string
  variantResults: ReportVariantResult[]
}

export interface CreateCampaignPayload {
  name: string
  description?: string
  platform: string
  budget: number
  currency: string
  testWindowHrs: number
  minImpressions: number
  dryRun: boolean
}

/* ---------- Campaigns (direct Supabase) ---------- */

const DEFAULT_WORKSPACE_ID = 'default-workspace'

export async function getCampaigns(): Promise<Campaign[]> {
  const { data, error } = await supabase
    .from('Campaign')
    .select('*')
    .order('createdAt', { ascending: false })

  if (error) throw error

  const campaigns = data as Campaign[]
  if (campaigns.length === 0) return campaigns

  const campaignIds = campaigns.map(c => c.id)

  // Batch fetch all creatives and variants for count, in 2 queries total
  const [creativesRes, variantsRes] = await Promise.all([
    supabase.from('Creative').select('campaignId').in('campaignId', campaignIds),
    supabase.from('Variant').select('campaignId').in('campaignId', campaignIds),
  ])

  // Count per campaign
  const creativeCounts = new Map<string, number>()
  for (const c of creativesRes.data ?? []) {
    creativeCounts.set(c.campaignId, (creativeCounts.get(c.campaignId) ?? 0) + 1)
  }
  const variantCounts = new Map<string, number>()
  for (const v of variantsRes.data ?? []) {
    variantCounts.set(v.campaignId, (variantCounts.get(v.campaignId) ?? 0) + 1)
  }

  for (const c of campaigns) {
    c._count = {
      creatives: creativeCounts.get(c.id) ?? 0,
      variants: variantCounts.get(c.id) ?? 0,
    }
  }

  return campaigns
}

export async function getCampaign(id: string): Promise<Campaign> {
  const [campaignRes, creativesRes, creativesCount, variantsCount] = await Promise.all([
    supabase.from('Campaign').select('*').eq('id', id).single(),
    supabase
      .from('Creative')
      .select('id, campaignId, fileName, assetType, mimeType, storagePath, copyText, ctaText, createdAt, fileSize, width, height, metadata')
      .eq('campaignId', id)
      .order('createdAt', { ascending: false })
      .limit(50),
    supabase.from('Creative').select('id', { count: 'exact', head: true }).eq('campaignId', id),
    supabase.from('Variant').select('id', { count: 'exact', head: true }).eq('campaignId', id),
  ])

  if (campaignRes.error) throw campaignRes.error

  const campaign = campaignRes.data as Campaign
  campaign.creatives = (creativesRes.data ?? []) as Creative[]
  campaign._count = {
    creatives: creativesCount.count ?? 0,
    variants: variantsCount.count ?? 0,
  }

  return campaign
}

export async function createCampaign(payload: CreateCampaignPayload): Promise<Campaign> {
  // Ensure default workspace exists
  await supabase.from('Workspace').upsert({ id: DEFAULT_WORKSPACE_ID, name: 'Default Workspace' })

  const { data, error } = await supabase
    .from('Campaign')
    .insert({ ...payload, workspaceId: DEFAULT_WORKSPACE_ID })
    .select()
    .single()

  if (error) throw error
  return data as Campaign
}

export async function updateCampaign(id: string, payload: Partial<CreateCampaignPayload & { status: string }>): Promise<Campaign> {
  const { data, error } = await supabase
    .from('Campaign')
    .update(payload)
    .eq('id', id)
    .select()
    .single()

  if (error) throw error
  return data as Campaign
}

export async function deleteCampaign(id: string): Promise<void> {
  const { data } = await api.delete(`/campaigns/${id}`)
  return data
}

export async function pauseCampaign(id: string): Promise<Campaign> {
  return updateCampaign(id, { status: 'PAUSED' } as never)
}

export async function resumeCampaign(id: string): Promise<Campaign> {
  return updateCampaign(id, { status: 'RUNNING' } as never)
}

export async function archiveCampaign(id: string): Promise<Campaign> {
  return updateCampaign(id, { status: 'ARCHIVED' } as never)
}

/* ---------- Creatives (direct Supabase for reads) ---------- */

export async function getCreatives(campaignId: string): Promise<Creative[]> {
  const { data, error } = await supabase
    .from('Creative')
    .select('*')
    .eq('campaignId', campaignId)
    .order('createdAt', { ascending: false })

  if (error) throw error
  return data as Creative[]
}

export async function getCreative(id: string): Promise<Creative> {
  const { data, error } = await supabase
    .from('Creative')
    .select('*')
    .eq('id', id)
    .single()

  if (error) throw error
  return data as Creative
}

// Upload still goes through the backend (ZIP processing)
export async function uploadCreatives(campaignId: string, file: File): Promise<Creative[]> {
  const form = new FormData()
  form.append('file', file)
  const { data } = await api.post(`/campaigns/${campaignId}/creatives/upload`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data
}

/* ---------- Variants (direct Supabase for reads) ---------- */

export async function getVariants(campaignId: string): Promise<Variant[]> {
  const { data, error } = await supabase
    .from('Variant')
    .select('*')
    .eq('campaignId', campaignId)
    .order('createdAt', { ascending: true })

  if (error) throw error

  const variants = data as Variant[]
  if (variants.length === 0) return variants

  // Fetch ALL metrics for these variants in one query, ordered by pulledAt desc
  const variantIds = variants.map(v => v.id)
  const { data: allMetrics } = await supabase
    .from('Metric')
    .select('variantId, ctr, impressions, clicks, spend, roas, pulledAt')
    .in('variantId', variantIds)
    .order('pulledAt', { ascending: false })

  // Build a map of variantId -> latest metric (first occurrence since ordered desc)
  const latestMetricMap = new Map<string, Variant['latestMetric']>()
  for (const m of allMetrics ?? []) {
    if (!latestMetricMap.has(m.variantId)) {
      latestMetricMap.set(m.variantId, {
        ctr: m.ctr, impressions: m.impressions, clicks: m.clicks,
        spend: m.spend, roas: m.roas,
      })
    }
  }

  for (const v of variants) {
    v.latestMetric = latestMetricMap.get(v.id)
  }

  return variants
}

// Generate stays on backend (Claude API + complex logic)
export async function generateVariants(campaignId: string): Promise<Variant[]> {
  const { data } = await api.post(`/campaigns/${campaignId}/variants/generate`, {})
  return data
}

export interface GenerateEvent {
  event: string
  data: {
    step?: string
    creative_index?: number
    total_creatives?: number
    creative_name?: string
    message: string
    using_claude?: boolean
    variants_generated?: number
    controls_created?: number
    test_variants_created?: number
    total_created?: number
    error?: boolean
    used_claude?: boolean
    dimension?: string
    count?: number
  }
}

export async function generateVariantsStream(
  campaignId: string,
  onEvent: (evt: GenerateEvent) => void,
  options?: { dimension?: string; count?: number },
): Promise<void> {
  const resp = await fetch(`/api/v1/campaigns/${campaignId}/variants/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dimension: options?.dimension ?? 'COPY', count: options?.count ?? 3 }),
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: resp.statusText }))
    throw new Error(err.detail || resp.statusText)
  }
  await _readSSEStream(resp, onEvent)
}

/* ---------- Metrics (direct Supabase) ---------- */

export async function getMetrics(variantId: string): Promise<Metric[]> {
  const { data, error } = await supabase
    .from('Metric')
    .select('*')
    .eq('variantId', variantId)
    .order('pulledAt', { ascending: true })

  if (error) throw error
  return data as Metric[]
}

export async function getSnapshots(variantId: string): Promise<Snapshot[]> {
  const { data, error } = await supabase
    .from('MetricSnapshot')
    .select('*')
    .eq('variantId', variantId)
    .order('snapshotAt', { ascending: true })

  if (error) throw error
  return data as Snapshot[]
}

export async function getCampaignMetrics(campaignId: string): Promise<CampaignMetrics> {
  // Reuse getVariants which already does batch metric fetching
  const variantsWithMetrics = await getVariants(campaignId)

  // Compute summary
  let totalImpressions = 0
  let totalSpend = 0
  let totalCtr = 0
  let ctrCount = 0
  let bestCtr: CampaignMetrics['best_ctr'] = null
  let bestRoas: CampaignMetrics['best_roas'] = null
  let mostImpressions: CampaignMetrics['most_impressions'] = null

  for (const v of variantsWithMetrics) {
    const m = v.latestMetric
    if (!m) continue

    totalImpressions += m.impressions
    totalSpend += m.spend
    totalCtr += m.ctr
    ctrCount++

    if (!bestCtr || m.ctr > bestCtr.value) {
      bestCtr = { variant_label: v.label, value: m.ctr }
    }
    if (m.roas != null && (!bestRoas || m.roas > bestRoas.value)) {
      bestRoas = { variant_label: v.label, value: m.roas }
    }
    if (!mostImpressions || m.impressions > mostImpressions.value) {
      mostImpressions = { variant_label: v.label, value: m.impressions }
    }
  }

  return {
    total_variants: variantsWithMetrics.length,
    total_impressions: totalImpressions,
    total_spend: totalSpend,
    avg_ctr: ctrCount > 0 ? totalCtr / ctrCount : 0,
    best_ctr: bestCtr,
    best_roas: bestRoas,
    most_impressions: mostImpressions,
    variants: variantsWithMetrics,
  }
}

/* ---------- Jobs (direct Supabase for reads, backend for triggers) ---------- */

export async function getJobs(campaignId: string): Promise<Job[]> {
  const { data, error } = await supabase
    .from('Job')
    .select('*')
    .eq('campaignId', campaignId)
    .order('scheduledAt', { ascending: false })

  if (error) throw error
  return data as Job[]
}

// Trigger stays on backend
export async function triggerJob(campaignId: string, type: string): Promise<Job> {
  const { data } = await api.post(`/campaigns/${campaignId}/jobs/${type}`)
  return data
}

/* ---------- Launch (backend — creates jobs + updates status) ---------- */

export async function launchCampaign(campaignId: string): Promise<Campaign> {
  const { data } = await api.post(`/campaigns/${campaignId}/launch`)
  return data
}

/* ---------- Report (direct Supabase) ---------- */

export async function getCampaignReport(campaignId: string): Promise<Report | null> {
  // Get stat test results
  const { data: statTest } = await supabase
    .from('StatTest')
    .select('*')
    .eq('campaignId', campaignId)
    .maybeSingle()

  // Get report narrative
  const { data: report } = await supabase
    .from('Report')
    .select('*')
    .eq('campaignId', campaignId)
    .maybeSingle()

  if (!statTest && !report) return null

  const results = statTest?.results ?? {}
  const variantResults: Report['variantResults'] = (results.variants ?? []).map((v: Record<string, unknown>) => ({
    variantId: v.variantId as string,
    label: v.label as string,
    isControl: v.isControl as boolean,
    impressions: v.impressions as number,
    clicks: v.clicks as number,
    ctr: v.ctr as number,
  }))

  return {
    winner: report?.winnerLabel ?? statTest?.summary?.match(/Winner: ([^(]+)/)?.[1]?.trim() ?? null,
    winnerVariantId: statTest?.winnerVariantId ?? null,
    confidence: statTest?.confidenceLevel ?? 0,
    lift: statTest?.liftPercent ? statTest.liftPercent / 100 : 0,
    p_value: statTest?.pValue ?? null,
    chi2: results.chi2 ?? null,
    significant: results.significant ?? false,
    narrative: report?.narrative ?? statTest?.summary ?? 'No narrative available.',
    variantResults,
  }
}

/* ---------- Scraper (backend — server-side scraping) ---------- */

export interface ScrapedAd {
  index: number
  source_url: string
  advertiser: string
  body_copy: string
  cta_text: string
  images: string[]
  videos: string[]
  image_urls: string[]
  video_urls: string[]
}

export interface ScrapeResult {
  total_ads: number
  total_images: number
  total_videos: number
  ads: ScrapedAd[]
  zip_path: string | null
}

export async function scrapeAds(urls: string[], campaignId?: string): Promise<ScrapeResult> {
  const { data } = await api.post('/scraper', { urls, campaignId })
  return data
}

/* ---------- Simulation endpoints ---------- */

export async function simulateMetrics(campaignId: string): Promise<unknown> {
  const { data } = await api.post(`/campaigns/${campaignId}/simulate/metrics`)
  return data
}

export async function simulateStats(campaignId: string): Promise<unknown> {
  const { data } = await api.post(`/campaigns/${campaignId}/simulate/stats`)
  return data
}

export async function simulateReport(campaignId: string): Promise<unknown> {
  const { data } = await api.post(`/campaigns/${campaignId}/simulate/report`)
  return data
}

/* ---------- Analyze: Vision + Transcript ---------- */

export async function analyzeCreative(creativeId: string): Promise<{
  creativeId: string
  assetType: string
  visualDescription: string
  transcript: string
}> {
  const { data } = await api.post(`/creatives/${creativeId}/analyze`)
  return data
}

export async function analyzeAllCreativesStream(
  campaignId: string,
  onEvent: (evt: GenerateEvent) => void,
): Promise<void> {
  const resp = await fetch(`/api/v1/campaigns/${campaignId}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!resp.ok) throw new Error(`Analyze failed: ${resp.status}`)
  const reader = resp.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    let currentEvent = ''
    for (const line of lines) {
      if (line.startsWith('event: ')) {
        currentEvent = line.slice(7)
      } else if (line.startsWith('data: ')) {
        try {
          const parsed = JSON.parse(line.slice(6))
          onEvent({ event: currentEvent, data: parsed })
        } catch { /* skip */ }
      }
    }
  }
}

/* ---------- Platform: Push ads + pull real metrics ---------- */

export interface PlatformStatus {
  meta: { configured: boolean; has_token: boolean; has_account: boolean }
  google: { configured: boolean; has_customer_id: boolean }
}

export async function getPlatformStatus(): Promise<PlatformStatus> {
  const { data } = await api.get('/platform/status')
  return data
}

export async function pushToPlatformStream(
  campaignId: string,
  onEvent: (evt: GenerateEvent) => void,
): Promise<void> {
  const resp = await fetch(`/api/v1/campaigns/${campaignId}/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: resp.statusText }))
    throw new Error(err.detail || resp.statusText)
  }
  await _readSSEStream(resp, onEvent)
}

export async function pullRealMetricsStream(
  campaignId: string,
  onEvent: (evt: GenerateEvent) => void,
): Promise<void> {
  const resp = await fetch(`/api/v1/campaigns/${campaignId}/pull-metrics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: resp.statusText }))
    throw new Error(err.detail || resp.statusText)
  }
  await _readSSEStream(resp, onEvent)
}

async function _readSSEStream(
  resp: Response,
  onEvent: (evt: GenerateEvent) => void,
): Promise<void> {
  const reader = resp.body?.getReader()
  if (!reader) throw new Error('No response body')
  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      const lines = part.split('\n')
      let eventName = ''
      let eventData = ''
      for (const line of lines) {
        if (line.startsWith('event: ')) eventName = line.slice(7)
        else if (line.startsWith('data: ')) eventData = line.slice(6)
      }
      if (eventName && eventData) {
        try { onEvent({ event: eventName, data: JSON.parse(eventData) }) } catch { /* skip */ }
      }
    }
  }
}

/* ---------- Variants: Delete ---------- */

export async function deleteVariant(variantId: string): Promise<{ deleted: string }> {
  const { data } = await api.delete(`/variants/${variantId}`)
  return data
}

export async function deleteAllVariants(campaignId: string): Promise<{ deleted_count: number }> {
  const { data } = await api.delete(`/campaigns/${campaignId}/variants`)
  return data
}

/* ---------- Dev: Reset all data ---------- */

export async function resetAllData(): Promise<{ tables_cleared: Record<string, number>; storage_files_deleted: number }> {
  const { data } = await api.delete('/campaigns/reset-all')
  return data
}

export default api
