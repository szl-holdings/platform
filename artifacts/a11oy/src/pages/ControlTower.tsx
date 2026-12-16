import { useEffect, useState } from 'react';
import { Layout } from '../components/layout';
import { PageHeader, KpiCard, SectionTitle, ProgressBar } from '../components/ui';

type EvidenceState = 'healthy' | 'degraded' | 'unavailable' | 'stale' | 'unknown';

const FABRIC_LAYERS = [
  { layer: 'signal_mesh', label: 'Signal Mesh' },
  { layer: 'causal_core', label: 'Causal Core' },
  { layer: 'context_engine', label: 'Context Engine' },
  { layer: 'workcell_engine', label: 'Workcell Engine' },
  { layer: 'covenant_layer', label: 'Covenant Layer' },
  { layer: 'mirror_eval', label: 'MirrorEval' },
  { layer: 'proof_ledger', label: 'Proof Ledger' },
];

const ALL_VERTICALS = [
  { id: 'vessels-maritime', label: 'Vessels Maritime' },
  { id: 'prism-counsel', label: 'Counsel' },
  { id: 'terra-real-estate', label: 'Terra Real Estate' },
  { id: 'aegis-defense', label: 'Aegis Defense' },
  { id: 'lyte-revenue', label: 'Lyte Revenue' },
  { id: 'carlota-jo', label: 'Carlota Jo' },
  { id: 'alloy-core', label: 'Alloy Core' },
  { id: 'tenax-cyber', label: 'TENAX Cyber' },
  { id: 'firestorm-ops', label: 'Firestorm Ops' },
  { id: 'nuro-forge', label: 'NuroForge AI' },
  { id: 'meridian-infra', label: 'Meridian Infra' },
  { id: 'constellation-graph', label: 'Constellation Graph' },
];

const STORAGE_MODES = [
  { mode: 'database', label: 'PostgreSQL', note: 'Primary durable store' },
  { mode: 'object-store', label: 'Object Store', note: 'Reports & exports' },
  { mode: 'local-cache', label: 'Local Cache', note: 'Ephemeral hot-path' },
  { mode: 'disabled', label: 'Air-Gapped', note: 'Sovereign deployments only' },
];

function StatusDot({ status }: { status: EvidenceState }) {
  const color = status === 'healthy' ? '#c9b787'
    : status === 'degraded' ? '#8a8a8a'
    : status === 'stale' ? '#b08d52'
    : status === 'unavailable' ? '#9a6b6b'
    : '#5e5e5e';
  const animated = status === 'healthy' || status === 'degraded';
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full flex-shrink-0"
      style={{
        backgroundColor: color,
        animation: animated ? 'pulse 2s infinite' : 'none',
        boxShadow: animated ? `0 0 4px ${color}` : 'none',
      }}
    />
  );
}

export interface McpReadiness {
  status: EvidenceState;
  observedAt: string | null;
  serviceRevision: string | null;
  sourceRevision: string | null;
  errors: string[];
  gatewayStatus: string | null;
  protocolVersion: string | null;
  workflowCount: number | null;
  authMode: string | null;
  writeGateStatus: string | null;
  approvalInboxDepth: number | null;
  blockedCallCount: number | null;
  evidenceChainAvailable: boolean | null;
  averageLatencyMs: number | null;
  readiness: { score: number | null; label: string | null; notes: string[] };
}

export interface Readiness {
  status: EvidenceState;
  observedAt: string | null;
  serviceRevision: string | null;
  sourceRevision: string | null;
  errors: string[];
  readinessScore: number | null;
  readinessLabel: string | null;
  verticals: { total: number | null; live: number | null; stub: number | null };
  fabricLayers: { total: number | null; healthy: number | null; degraded: number | null };
  proofChain: { available: boolean | null; packetCount: number | null; lastWrite: string | null };
  storage: { mode: string | null; healthy: boolean | null };
  mcpGateway: { reachable: boolean | null; protocolVersion: string | null };
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function unwrapPayload(payload: unknown): JsonRecord | null {
  const envelope = asRecord(payload);
  if (!envelope || ('ok' in envelope && envelope.ok !== true)) return null;
  return asRecord('data' in envelope ? envelope.data : envelope);
}

function evidenceFields(data: JsonRecord, readiness: JsonRecord | null) {
  const observedAt = readString(data.observedAt) ?? readString(data.observed_at_utc) ?? readString(data.observedAtUtc) ?? readString(data.timestamp);
  const serviceRevision = readString(data.serviceRevision) ?? readString(data.service_revision);
  const sourceRevision = readString(data.sourceRevision) ?? readString(data.source_revision);
  const rawStatus = readString(data.status)
    ?? readString(data.readinessStatus)
    ?? readString(readiness?.status)
    ?? readString(data.readinessLabel)
    ?? readString(readiness?.label);
  const normalizedStatus = rawStatus?.toLowerCase();
  let status: EvidenceState = 'unknown';
  if (observedAt && serviceRevision && sourceRevision) {
    status = normalizedStatus === 'healthy' || normalizedStatus === 'ready' || normalizedStatus === 'online'
      ? 'healthy'
      : normalizedStatus === 'degraded' || normalizedStatus === 'partial'
        ? 'degraded'
        : normalizedStatus === 'unavailable'
          ? 'unavailable'
          : normalizedStatus === 'stale'
            ? 'stale'
            : 'unknown';
  }
  return {
    status,
    observedAt,
    serviceRevision,
    sourceRevision,
    errors: readStringArray(data.errors),
  };
}

export function normalizeReadinessPayload(payload: unknown): Readiness | null {
  const data = unwrapPayload(payload);
  if (!data) return null;
  const readiness = asRecord(data.readiness);
  const verticals = asRecord(data.verticals);
  const fabricLayers = asRecord(data.fabricLayers);
  const proofChain = asRecord(data.proofChain);
  const storage = asRecord(data.storage);
  const mcpGateway = asRecord(data.mcpGateway);
  return {
    ...evidenceFields(data, readiness),
    readinessScore: readNumber(data.readinessScore) ?? readNumber(readiness?.score),
    readinessLabel: readString(data.readinessLabel) ?? readString(readiness?.label),
    verticals: {
      total: readNumber(verticals?.total),
      live: readNumber(verticals?.live),
      stub: readNumber(verticals?.stub),
    },
    fabricLayers: {
      total: readNumber(fabricLayers?.total),
      healthy: readNumber(fabricLayers?.healthy),
      degraded: readNumber(fabricLayers?.degraded),
    },
    proofChain: {
      available: readBoolean(proofChain?.available),
      packetCount: readNumber(proofChain?.packetCount),
      lastWrite: readString(proofChain?.lastWrite),
    },
    storage: {
      mode: readString(storage?.mode),
      healthy: readBoolean(storage?.healthy),
    },
    mcpGateway: {
      reachable: readBoolean(mcpGateway?.reachable),
      protocolVersion: readString(mcpGateway?.protocolVersion),
    },
  };
}

export function normalizeMcpReadinessPayload(payload: unknown): McpReadiness | null {
  const data = unwrapPayload(payload);
  if (!data) return null;
  const readiness = asRecord(data.readiness);
  return {
    ...evidenceFields(data, readiness),
    gatewayStatus: readString(data.gatewayStatus),
    protocolVersion: readString(data.protocolVersion) ?? readString(data.protocol_version),
    workflowCount: readNumber(data.workflowCount),
    authMode: readString(data.authMode),
    writeGateStatus: readString(data.writeGateStatus),
    approvalInboxDepth: readNumber(data.approvalInboxDepth),
    blockedCallCount: readNumber(data.blockedCallCount),
    evidenceChainAvailable: readBoolean(data.evidenceChainAvailable),
    averageLatencyMs: readNumber(data.averageLatencyMs),
    readiness: {
      score: readNumber(readiness?.score),
      label: readString(readiness?.label),
      notes: readStringArray(readiness?.notes),
    },
  };
}

function isUsable(data: { status: EvidenceState } | null): boolean {
  return data?.status === 'healthy' || data?.status === 'degraded';
}

function displayValue(value: unknown): string {
  return value === null || value === undefined || value === '' ? '--' : String(value);
}

function displayPercent(value: number | null): string {
  return value === null ? '--' : `${value}%`;
}

const API_BASE = `${typeof window !== 'undefined' ? window.location.origin : ''}${import.meta.env.BASE_URL ?? '/a11oy/'}`.replace(/\/a11oy\/?$/, '/api');
const API_ROOT = API_BASE.replace(/\/$/, '');

export function ControlTower() {
  const [mcpData, setMcpData] = useState<McpReadiness | null>(null);
  const [readinessData, setReadinessData] = useState<Readiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState(new Date());

  async function fetchData() {
    setLoading(true);
    setMcpData(null);
    setReadinessData(null);
    setFetchError(null);
    const readEndpoint = async (path: string) => {
      const response = await fetch(API_ROOT + path);
      if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
      return response.json();
    };
    const [mcpResult, readinessResult] = await Promise.allSettled([
      readEndpoint('/internal/a11oy/mcp/readiness'),
      readEndpoint('/internal/a11oy/readiness'),
    ]);
    const errors: string[] = [];
    if (mcpResult.status === 'fulfilled') {
      const normalized = normalizeMcpReadinessPayload(mcpResult.value);
      if (normalized) setMcpData(normalized);
      else errors.push('MCP readiness returned no source-bound data');
    } else {
      errors.push(`MCP readiness unavailable: ${mcpResult.reason instanceof Error ? mcpResult.reason.message : 'request failed'}`);
    }
    if (readinessResult.status === 'fulfilled') {
      const normalized = normalizeReadinessPayload(readinessResult.value);
      if (normalized) setReadinessData(normalized);
      else errors.push('Readiness returned no source-bound data');
    } else {
      errors.push(`Readiness unavailable: ${readinessResult.reason instanceof Error ? readinessResult.reason.message : 'request failed'}`);
    }
    setFetchError(errors.length ? errors.join(' | ') : null);
    setLoading(false);
    setLastRefresh(new Date());
  }

  useEffect(() => { void fetchData(); }, []);

  const readinessUsable = isUsable(readinessData);
  const mcpUsable = isUsable(mcpData);
  const overallScore = readinessUsable ? readinessData?.readinessScore ?? null : null;
  const overallLabel = readinessUsable ? readinessData?.status ?? 'unknown' : 'unknown';
  const liveVerticals = readinessUsable ? readinessData?.verticals.live ?? null : null;
  const stubVerticals = readinessUsable ? readinessData?.verticals.stub ?? null : null;
  const verticalTotal = readinessUsable ? readinessData?.verticals.total ?? null : null;
  const healthyLayers = readinessUsable ? readinessData?.fabricLayers.healthy ?? null : null;
  const totalLayers = readinessUsable ? readinessData?.fabricLayers.total ?? null : null;
  const proofPackets = readinessUsable ? readinessData?.proofChain.packetCount ?? null : null;
  const scoreColor = overallScore !== null && overallScore >= 90 ? '#c9b787' : '#8a8a8a';
  const mcpNotes = mcpData?.readiness.notes ?? [];

  return (
    <Layout>
      <div className="flex items-start justify-between gap-4 mb-6">
        <PageHeader
          label="CONTROL TOWER"
          title="A11oy Operational Control Tower"
          subtitle="Unified operational cockpit for source-bound readiness, gateway evidence, vertical coverage, proof-chain depth, and storage state."
          status={overallLabel === 'healthy' ? 'LIVE' : overallLabel === 'degraded' ? 'WARN' : overallLabel === 'unavailable' ? 'UNAVAILABLE' : 'GATED'}
        />
        <button
          onClick={() => void fetchData()}
          className="flex-shrink-0 px-3 py-1.5 rounded text-xs font-mono transition-all"
          style={{
            background: 'rgba(201,183,135,0.1)', border: '1px solid rgba(201,183,135,0.25)',
            color: '#c9b787', cursor: 'pointer', marginTop: '0.25rem',
          }}
        >
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </div>

      <div className="text-xs font-mono mb-6" style={{ color: 'var(--color-a11oy-text-ghost)' }}>
        Last refresh: {lastRefresh.toLocaleTimeString()} · Evidence state: {overallLabel}
      </div>

      {fetchError && (
        <div className="rounded-lg border p-4 mb-6 text-xs font-mono" style={{ background: 'rgba(154,107,107,0.08)', borderColor: 'rgba(154,107,107,0.35)', color: '#d4a6a6' }}>
          {fetchError}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <KpiCard label="READINESS SCORE" value={displayPercent(overallScore)} sub={overallLabel} accent={scoreColor} />
        <KpiCard label="VERTICALS LIVE" value={liveVerticals === null || verticalTotal === null ? '—' : `${liveVerticals}/${verticalTotal}`} sub={stubVerticals === null ? 'unverified' : `${stubVerticals} stubs`} accent="#c9b787" />
        <KpiCard label="FABRIC HEALTH" value={healthyLayers === null || totalLayers === null ? '—' : `${healthyLayers}/${totalLayers}`} sub={healthyLayers === null ? 'unverified' : 'layers healthy'} accent="#c9b787" />
        <KpiCard label="PROOF PACKETS" value={displayValue(proofPackets)} sub={proofPackets === null ? 'unverified' : 'source-bound'} accent="#b08d52" />
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <div>
          <SectionTitle>MCP Gateway</SectionTitle>
          <div className="rounded-lg border p-5" style={{ backgroundColor: 'var(--color-a11oy-card)', borderColor: 'var(--color-a11oy-border)' }}>
            <div className="flex items-center gap-2 mb-4">
              <StatusDot status={mcpData?.status ?? 'unknown'} />
              <span className="font-semibold text-sm" style={{ color: 'var(--color-a11oy-text)' }}>
                Gateway {mcpData?.status ?? 'unknown'}
              </span>
              <span className="ml-auto text-xs font-mono px-2 py-0.5 rounded" style={{ background: 'rgba(201,183,135,0.12)', color: '#c9b787' }}>
                {mcpUsable ? displayPercent(mcpData?.readiness.score ?? null) : '—'} ready
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs mb-4">
              {[
                { label: 'Auth Mode', value: mcpUsable ? mcpData?.authMode : null },
                { label: 'Write Gate', value: mcpUsable ? mcpData?.writeGateStatus : null },
                { label: 'Approval Depth', value: mcpUsable ? mcpData?.approvalInboxDepth : null },
                { label: 'Blocked Calls', value: mcpUsable ? mcpData?.blockedCallCount : null },
                { label: 'Workflows', value: mcpUsable ? mcpData?.workflowCount : null },
                { label: 'Protocol', value: mcpUsable ? mcpData?.protocolVersion : null },
                { label: 'Avg Latency', value: mcpUsable && mcpData?.averageLatencyMs != null ? `${mcpData.averageLatencyMs}ms` : null },
                { label: 'Evidence Chain', value: mcpUsable ? (mcpData?.evidenceChainAvailable ? 'available' : 'unavailable') : null },
              ].map(item => (
                <div key={item.label}>
                  <div className="font-mono" style={{ color: 'var(--color-a11oy-text-ghost)' }}>{item.label}</div>
                  <div className="font-mono" style={{ color: '#c9b787' }}>{displayValue(item.value)}</div>
                </div>
              ))}
            </div>
            {mcpNotes.length ? mcpNotes.map(note => (
              <div key={note} className="flex items-center gap-2 text-xs" style={{ color: 'var(--color-a11oy-text-sub)' }}>
                <span style={{ color: '#c9b787' }}>✓</span> {note}
              </div>
            )) : (
              <div className="text-xs" style={{ color: 'var(--color-a11oy-text-ghost)' }}>
                No source-bound gateway notes were returned.
              </div>
            )}
          </div>
        </div>

        <div>
          <SectionTitle>Fabric Layer Health</SectionTitle>
          <div className="rounded-lg border p-4 mb-3 text-xs" style={{ backgroundColor: 'var(--color-a11oy-card)', borderColor: 'var(--color-a11oy-border)', color: 'var(--color-a11oy-text-ghost)' }}>
            Per-layer evidence is shown only when the source-bound readiness response returns it. Current aggregate health is {healthyLayers === null || totalLayers === null ? 'unverified' : `${healthyLayers}/${totalLayers}`}.
          </div>
          <div className="flex flex-col gap-2">
            {FABRIC_LAYERS.map(layer => (
              <div
                key={layer.layer}
                className="flex items-center gap-3 px-3 py-2.5 rounded"
                style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.06)' }}
              >
                <StatusDot status="unknown" />
                <span className="text-xs font-medium flex-1" style={{ color: 'var(--color-a11oy-text-sub)' }}>{layer.label}</span>
                <span className="text-xs font-mono" style={{ color: 'var(--color-a11oy-text-ghost)' }}>unverified</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <div>
          <SectionTitle>Vertical Pack Readiness</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {ALL_VERTICALS.map(vertical => (
              <div
                key={vertical.id}
                className="flex items-center gap-2 px-3 py-2 rounded text-xs"
                style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}
              >
                <StatusDot status="unknown" />
                <span className="truncate" style={{ color: 'var(--color-a11oy-text-ghost)' }}>{vertical.label}</span>
                <span className="ml-auto font-mono flex-shrink-0" style={{ color: '#5e5e5e' }}>unverified</span>
              </div>
            ))}
          </div>
          <div className="mt-3 p-3 rounded text-xs" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)' }}>
            <div className="flex items-center justify-between mb-1">
              <span style={{ color: 'var(--color-a11oy-text-ghost)' }}>Pack coverage</span>
              <span className="font-mono" style={{ color: '#c9b787' }}>{liveVerticals === null || verticalTotal === null ? '—' : `${liveVerticals}/${verticalTotal}`}</span>
            </div>
            {liveVerticals !== null && verticalTotal !== null && (
              <ProgressBar value={liveVerticals} max={verticalTotal} color="#c9b787" />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div>
            <SectionTitle>Proof Chain</SectionTitle>
            <div className="rounded-lg border p-4 flex flex-col gap-3" style={{ backgroundColor: 'var(--color-a11oy-card)', borderColor: 'var(--color-a11oy-border)' }}>
              {[
                { label: 'Chain Status', value: readinessUsable ? displayValue(readinessData?.proofChain.available ? 'available' : 'unavailable') : '—', color: readinessUsable ? '#c9b787' : undefined },
                { label: 'Total Packets', value: readinessUsable ? displayValue(proofPackets) : '—' },
                { label: 'Integrity Score', value: '—' },
                { label: 'Hash Algorithm', value: '—' },
                { label: 'Verification', value: '—' },
              ].map(item => (
                <div key={item.label} className="flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--color-a11oy-text-ghost)' }}>{item.label}</span>
                  <span className="font-mono" style={{ color: item.color ?? 'var(--color-a11oy-text-sub)' }}>{item.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <SectionTitle>Storage Providers</SectionTitle>
            <div className="flex flex-col gap-2">
              {STORAGE_MODES.map(storage => (
                <div
                  key={storage.mode}
                  className="flex items-center gap-3 px-3 py-2.5 rounded text-xs"
                  style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.06)' }}
                >
                  <StatusDot status="unknown" />
                  <div className="flex-1">
                    <div className="font-medium" style={{ color: 'var(--color-a11oy-text-ghost)' }}>{storage.label}</div>
                    <div style={{ color: 'var(--color-a11oy-text-ghost)' }}>{storage.note}</div>
                  </div>
                  <span className="font-mono" style={{ color: '#5e5e5e' }}>unverified</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border p-4 text-xs font-mono" style={{ backgroundColor: 'var(--color-a11oy-card)', borderColor: 'var(--color-a11oy-border)' }}>
        <div style={{ color: 'var(--color-a11oy-text-ghost)' }}>Source revision</div>
        <div style={{ color: '#c9b787' }}>{displayValue(readinessData?.sourceRevision)}</div>
        <div className="mt-2" style={{ color: 'var(--color-a11oy-text-ghost)' }}>Service revision</div>
        <div style={{ color: '#c9b787' }}>{displayValue(readinessData?.serviceRevision)}</div>
        <div className="mt-2" style={{ color: 'var(--color-a11oy-text-ghost)' }}>Observed at</div>
        <div style={{ color: '#c9b787' }}>{displayValue(readinessData?.observedAt)}</div>
      </div>
    </Layout>
  );
}
