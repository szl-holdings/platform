export type LineageDisplayRow = {
  label: string;
  repo: string | null;
  revision: string | null;
  status: 'SOURCE_DECLARED' | 'UNAVAILABLE';
};
export type DeclaredLineageView = {
  model: string | null;
  source_scope: 'HISTORICAL_FIXTURE' | 'SOURCE_DECLARATION' | 'UNAVAILABLE';
  source_reference: { commit: string; blob: string } | null;
  rows: LineageDisplayRow[];
  comparison: 'UNAVAILABLE' | 'DECLARED_LOAD_BASE_MATCH' | 'DECLARED_LOAD_BASE_CONFLICT';
  production_authority: false;
};
export function projectDeclaredLineage(artifact: unknown, reference: unknown): DeclaredLineageView;
