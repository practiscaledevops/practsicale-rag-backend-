import {describe,it,expect} from 'vitest';
import {referencedScript} from '../src/lib/referenced-script';
const series={role:'assistant',content:Array.from({length:10},(_,i)=>'## Script '+(i+1)+' — Title\n\n'+('First sentence. '.repeat(320))+'Idea '+(i+1)+'. That is the end.\n\n**Internal evidence note:** do not quote this.').join('\n\n')};

describe('numbered draft edits',()=>{
  it('reads the requested late section without internal notes and ignores an intervening clarification',()=>{
    expect(series.content.indexOf('## Script 10')).toBeGreaterThan(40000);
    const found=referencedScript('Quote the last two spoken sentences of script 10 exactly, then give the team one coaching drill based on that close. Under 75 words.',[series,{role:'assistant',content:'Please paste the script.'}]);
    expect(found?.quote).toBe('Idea 10. That is the end.');
    expect(found?.spoken).not.toContain('Idea 9.');
    expect(found?.context).not.toContain('Internal evidence');
  });
  it('uses the newest series and never looks past a missing number or ambiguous duplicate',()=>{
    const recent={role:'assistant',content:'## Script 1 — New\n\nNew draft.'};
    expect(referencedScript('Edit script #1',[series,recent])?.spoken).toBe('New draft.');
    expect(referencedScript('Rewrite script 3',[series,recent])).toBeNull();
    expect(referencedScript('Rewrite script 1',[{...recent,content:recent.content+'\n'+recent.content}])).toBeNull();
  });
  it.each(['Compare script 3 to calls last week','Use script 4 from the playbook','Use script 1 and 2','Use script 1 and script 3','Write ten video scripts 5 mins'])('leaves mixed or new tasks to the ordinary planner: %s',q=>expect(referencedScript(q,[series])).toBeNull());
  it('never reads a user-supplied heading as an assistant draft',()=>expect(referencedScript('Quote script 1',[{...series,role:'user'}])).toBeNull());
});