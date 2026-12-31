// Read-only source declaration projection. No provider or execution authority.
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const pin = x => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x);
const repo = x => typeof x === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(x);
const unknown = label => ({ label, repo: null, revision: null, status: 'UNAVAILABLE' });
function edge(record, label) {
  if (!isObject(record) || !repo(record.repo_id) || !pin(record.revision)) return unknown(label);
  return { label, repo: record.repo_id, revision: record.revision, status: 'SOURCE_DECLARED' };
}
function unique(lineage, role, label) {
  const matches = Array.isArray(lineage) ? lineage.filter(x => isObject(x) && x.relation === role) : [];
  return matches.length === 1 ? edge(matches[0], label) : unknown(label);
}
export function projectDeclaredLineage(artifact, reference) {
  const scope = reference?.scope;
  const identified = isObject(reference) && pin(reference.commit) && pin(reference.blob) &&
    ['HISTORICAL_FIXTURE','SOURCE_DECLARATION'].includes(scope);
  const empty = [unknown('Upstream lineage'),unknown('Training implementation'),unknown('Adapter load base')];
  if (!identified || !isObject(artifact) || !repo(artifact.repo_id)) {
    return {model:null, source_scope:'UNAVAILABLE', source_reference:null, rows:empty,
      comparison:'UNAVAILABLE', production_authority:false};
  }
  const upstream = unique(artifact.lineage,'declared_upstream_lineage','Upstream lineage');
  const implementation = unique(artifact.lineage,'training_implementation','Training implementation');
  const adapter = artifact.adapter_binding;
  const load = isObject(adapter) ? edge({repo_id:adapter.base_model_repo_id,revision:adapter.base_model_revision},'Adapter load base') : unknown('Adapter load base');
  const allPresent=[upstream,implementation,load].every(x=>x.status==='SOURCE_DECLARED');
  const comparison=!allPresent?'UNAVAILABLE':implementation.repo===load.repo && implementation.revision===load.revision?'DECLARED_LOAD_BASE_MATCH':'DECLARED_LOAD_BASE_CONFLICT';
  return {model:artifact.repo_id,source_scope:scope,source_reference:{commit:reference.commit,blob:reference.blob},
    rows:[upstream,implementation,load],comparison,production_authority:false};
}
