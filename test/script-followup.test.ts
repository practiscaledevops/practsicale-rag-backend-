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
