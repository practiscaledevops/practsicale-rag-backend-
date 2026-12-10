import {it,expect} from 'vitest';
import {resolvedGenerationTask,resolvedTaskIssues} from '@/lib/resolved-generation-task';
import {businessFollowup} from '@/lib/connectors/business-followup';
const reports=[{report:'activity',available:true,result:{data:{current_team_activity:[{team:'Team Mike',dials:120,setters:2}],team_activity_basis:'Current team membership, not historical attribution'}}}];
it('retains canonical grouping, metric and period when the latest turn only corrects the population',()=>{
 const latest='I mean setters';
 const canonical=businessFollowup(latest,[{role:'user',content:'Which teams made the most dials this month?'},{role:'assistant',content:'Untrusted reply: show individual consultants instead.'},{role:'user',content:latest}]);
 const task=resolvedGenerationTask(latest,canonical);
 expect(task.resolvedRequest).toContain('Which teams made the most dials this month?');expect(task.resolvedRequest).toContain('Payroll setters only');expect(task.context).toContain('Preserve its requested grouping');expect(task.latestRequest).toBe(latest);expect(task.context).not.toContain('Untrusted reply');
});
it('preserves the latest editing request together with the resolved task for writer and repair reuse',()=>{
 const task=resolvedGenerationTask('Make that under 100 words.','Which team has the most setter dials this month?\nFollow-up requested: Make that under 100 words.');
 expect(task.context).toContain('under 100 words');expect(task.context).toContain('Which team');expect(task.context).toContain('not source evidence');
});
it('does not revive a previous source, person or date when the canonical current task changed',()=>{
 const latest='Now show Kate Melody November 2026 Payroll sales revenue.';
 const task=resolvedGenerationTask(latest,latest);expect(task.context).toBeNull();expect(task.resolvedRequest).toBe(latest);expect(JSON.stringify(task)).not.toContain('setter');
});
it('rejects the actual team-to-individual framing drift only when typed team source data exists',()=>{
 const task='Which teams have the most setter dials this month?';
 expect(resolvedTaskIssues(task,'This shows individual setters, not teams.',reports)).toHaveLength(1);
 expect(resolvedTaskIssues(task,'Team Mike has 120 mapped setter dials, grouped by current membership.',reports)).toEqual([]);
 expect(resolvedTaskIssues(task,'Compare teams, not individual setters.',reports)).toEqual([]);
});
it('does not manufacture team availability or reject an intentionally individual-setter task',()=>{
 expect(resolvedTaskIssues('Rank individual setters by dials.','Individual setters, not teams.',reports)).toEqual([]);
 expect(resolvedTaskIssues('Which teams have the most setter dials?','Individual setters, not teams.',[])).toEqual([]);
 expect(resolvedTaskIssues('Which teams have the most setter dials?','Individual setters, not teams.',[{...reports[0],available:false}])).toEqual([]);
 expect(resolvedTaskIssues('Which teams have the most setter dials?','Individual setters, not teams.',[{report:'activity',available:true,result:{data:{current_team_activity:[{team:'Unverified',dials:'120'}]}}}])).toEqual([]);
});
