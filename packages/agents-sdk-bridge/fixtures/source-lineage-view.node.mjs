import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectDeclaredLineage } from '@workspace/agents-sdk-bridge/source-lineage-view';

const ref={scope:'SOURCE_DECLARATION',commit:'1'.repeat(40),blob:'2'.repeat(40)};
const base={repo_id:'demo/model',lineage:[
  {relation:'declared_upstream_lineage',repo_id:'demo/upstream',revision:'3'.repeat(40)},
  {relation:'training_implementation',repo_id:'demo/implementation',revision:'4'.repeat(40)}],
  adapter_binding:{base_model_repo_id:'demo/implementation',base_model_revision:'4'.repeat(40)}};
test('preserves distinct evidence labels and does not claim permission',()=>{
 const q=projectDeclaredLineage(base,ref);
 assert.equal(q.comparison,'DECLARED_LOAD_BASE_MATCH');
 assert.deepEqual(q.rows.map(x=>x.repo),['demo/upstream','demo/implementation','demo/implementation']);
 assert.equal(q.production_authority,false);
});
test('upstream substitution conflicts although valid shape',()=>{
 const q=projectDeclaredLineage({...base,adapter_binding:{base_model_repo_id:'demo/upstream',base_model_revision:'3'.repeat(40)}},ref);
 assert.equal(q.comparison,'DECLARED_LOAD_BASE_CONFLICT');
 assert.equal(q.production_authority,false);
});
test('historical scope and source identity remain explicit',()=>{
 const q=projectDeclaredLineage(base,{...ref,scope:'HISTORICAL_FIXTURE'});
 assert.equal(q.source_scope,'HISTORICAL_FIXTURE');
 assert.deepEqual(q.source_reference,{commit:ref.commit,blob:ref.blob});
 assert.equal(q.production_authority,false);
});
test('missing exact pin or duplicate role is unavailable',()=>{
 const q=projectDeclaredLineage({...base,lineage:[...base.lineage,base.lineage[1]]},ref);
 assert.equal(q.rows[1].status,'UNAVAILABLE');
 assert.equal(q.comparison,'UNAVAILABLE');
 assert.equal(projectDeclaredLineage({...base,adapter_binding:{base_model_repo_id:'demo/implementation',base_model_revision:'main'}},ref).comparison,'UNAVAILABLE');
});
test('unidentified source or invalid artifact refuses projection',()=>{
 for(const r of [null,{...ref,blob:'main'},{...ref,scope:'LIVE_VERIFIED'}])assert.equal(projectDeclaredLineage(base,r).source_scope,'UNAVAILABLE');
 assert.equal(projectDeclaredLineage(null,ref).model,null);
});
test('missing adapter is not a claimed match',()=>{
 const q=projectDeclaredLineage({...base,adapter_binding:null},ref);
 assert.equal(q.rows[2].status,'UNAVAILABLE');
 assert.equal(q.comparison,'UNAVAILABLE');
 assert.equal(q.production_authority,false);
});
