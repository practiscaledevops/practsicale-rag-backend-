import {it,expect} from 'vitest';
import {scriptOrdinal,scriptSlice,exactScriptMetadata,wantsScriptTitles,savedScriptTitles} from '@/lib/jobs/script-followup';
import {completedResearchReference} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402';
const all=Array.from({length:10},(_,i)=>'## Script '+(i+1)+' — Video '+(i+1)+'\n\nThumbnail: Image '+(i+1)+'\n\nLong script '+i+'\n\n').join('');
it('selects one explicit item from the right completed series, even past the ordinary chat window',()=>{
 const q='Give me only the exact title and thumbnail text for script 10.';
 expect(completedResearchReference(q,[{role:'assistant',content:all+'[Completed research job: '+id+']'}])).toBe(id);
 const selected=scriptSlice(q,all);
 expect(selected).not.toContain('Video 9');
 expect(exactScriptMetadata(q,selected)).toBe('**Title**  \nVideo 10\n\n**Thumbnail**  \nImage 10');
 expect(exactScriptMetadata(q+' and a new hook',selected)).toBeUndefined();
 expect(scriptSlice('Rewrite the hook of script 3',all)).toContain('Video 3');
});
it.each(['Show script 3 and 4','Give me script 1 and script 2','Write 10 more scripts','Show script 3 for new calls','Compare script 3 to the others','Show script 3 from the first series'])('does not narrow mixed requests %s',q=>expect(scriptOrdinal(q)).toBeUndefined());

it('copies requested metadata without replaying the entire series or handling rewrites as lookups',()=>{
 const title='Give me only the exact title for script 9.';
 expect(exactScriptMetadata(title,scriptSlice(title,all))).toBe('Video 9');
 expect(exactScriptMetadata(title.replace('title','thumbnail text'),scriptSlice(title,all))).toBe('Image 9');
 expect(exactScriptMetadata('Improve the title for script 9.',scriptSlice(title,all))).toBeUndefined();
 expect(wantsScriptTitles('List all the script titles.')).toBe(true);
 expect(completedResearchReference('List all the script titles.',[{role:'assistant',content:'[Completed research job: '+id+']'}])).toBe(id);
 expect(wantsScriptTitles('List all the script titles and suggest new ones.')).toBe(false);
 expect(savedScriptTitles(all)?.split('\n')).toHaveLength(10);
 expect(savedScriptTitles(all.replace('Script 2','Script 7'))).toBeUndefined();
});


it('resolves that same script to the latest hook copy within the same saved-job edit chain',async()=>{const {resolveScriptEditContinuation}=await import('@/lib/jobs/script-followup');const first='Rewrite only the opening hook for script 13 in a warm, conversational tone. Keep the same point, under 40 words. Return only the hook.',next='Rewrite only the opening hook of that same script in a more direct tone. Keep the same point. Under 30 words. Return only the hook.';const latest='A clear next step beats another vague promise.';const history=[{role:'user',content:first},{role:'assistant',content:latest+'\n\n[Completed research job: '+id+']'},{role:'user',content:next}];expect(resolveScriptEditContinuation(next,history,id)).toEqual({number:13,task:next.replace('that same script','script 13'),copy:latest});const third='Rewrite only the opening hook of that same script in a calmer tone. Return only the hook.';expect(resolveScriptEditContinuation(third,[...history,{role:'assistant',content:'Newest hook, same point. [Completed research job: '+id+']'}],id)?.copy).toBe('Newest hook, same point.');});
it('rejects stale, ambiguous, different-job or source-changing same-script references',async()=>{const {resolveScriptEditContinuation}=await import('@/lib/jobs/script-followup');const task='Rewrite only the opening hook of that same script. Return only the hook.',prior={role:'user',content:'Rewrite only the opening hook for script 13. Return only the hook.'},answer={role:'assistant',content:'Latest hook. [Completed research job: '+id+']'};for(const history of [[answer],[prior,{...answer,content:'No job reference'}],[prior,{...answer,content:'Hook. [Completed research job: 11111111-1111-4111-8111-111111111111]'}],[prior,answer,{role:'user',content:'Switch to Payroll revenue'},{...answer}]])expect(resolveScriptEditContinuation(task,history,id)).toBeUndefined();expect(resolveScriptEditContinuation('Rewrite only the opening hook of that same script using new calls',[prior,answer],id)).toBeUndefined();});

it.each(['Rewrite only the opening hook of that same script, using every example from the full script.','Rewrite only the opening hook of that same script and preserve all claims from the body.','Rewrite only the opening hook of that same script using its conclusion.'])('does not shrink an edit with additional whole-script constraints: %s',async task=>{const {isAnchoredScriptHookEdit,isScriptOpeningEdit}=await import('@/lib/jobs/script-followup');expect(isScriptOpeningEdit(task)).toBe(false);expect(isAnchoredScriptHookEdit(task)).toBe(false);});
