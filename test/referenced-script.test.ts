import {describe,it,expect} from 'vitest';
import {referencedScript,scoringScriptEdit,editGuideRefs,openingCopyEdit} from '../src/lib/referenced-script';
const series={role:'assistant',content:Array.from({length:10},(_,i)=>'## Script '+(i+1)+' — Title\n\n'+('First sentence. '.repeat(320))+'Idea '+(i+1)+'. That is the end.\n\n**Internal evidence note:** do not quote this.').join('\n\n')};

describe('numbered draft edits',()=>{
  it('keeps time and comparison requests on the full evidence path',()=>{
    expect(openingCopyEdit('Make the opening warmer.')).toBe(true);
    for(const text of ['Include timestamps','When did it start?','Use the call date','Compare all clips','Mention 8:30'])
      expect(openingCopyEdit('Rewrite the opening. '+text)).toBe(false);
  });
  it('carries the cited writing method and separates supporting guides on an explicit same-framework edit',()=>{
    const id='12345678-1234-1234-1234-123456789abc';
    const draft={role:'assistant',content:'## Script 2 — Edit\n\n### Spoken script\n\nTry it.\n\n### Production notes\n- **Framework:** ABC-999 ['+id+']\n- Method: XYZ-120 ['+id+']'};
    const ref=referencedScript('Rewrite script 2',[draft]);
    expect(editGuideRefs('Keep the same concern, example and framework.',ref)).toEqual({main:'ABC-999',refs:['ABC-999','XYZ-120']});
    expect(editGuideRefs('Use a different framework.',ref)).toBeUndefined();
  });
  it('locates source notes only within the requested script for a sourced edit',()=>{
    const ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'];
    const draft={role:'assistant',content:ids.map((id,i)=>'## Script '+(i+1)+' — Title\n\n### Spoken script\n\nHello.\n\n### Production notes\n\nConcern ['+id+']').join('\n\n')};
    const q='Rewrite the opening of script 2, citing the same Scoring section.';
    expect(scoringScriptEdit(q,[draft])?.noteIds).toEqual([ids[1]]);
    expect(scoringScriptEdit('Rewrite script 2',[draft])).toBeNull();
    expect(scoringScriptEdit(q+' Compare calls.',[draft])).toBeNull();
    expect(scoringScriptEdit(q,[{...draft,role:'user'}])).toBeNull();
  });
  it('quotes verified speech rather than a strategy, alternative hook, or final audit',()=>{
    const draft={role:'assistant',content:'## Script 2 — Intro\n\nStrategy card. Alternate hook.\n\nSources: internal\n\n### Spoken script\n\nWho do you serve? Tell the provider.\n\n### Production notes\n\nCheck the recording.'};
    expect(referencedScript('Quote the first sentence of script 2',[draft])?.quote).toBe('Who do you serve?');
    expect(referencedScript('Quote the last sentence of script 2',[draft])?.quote).toBe('Tell the provider.');
    expect(referencedScript('Rewrite script 2',[draft])?.spoken).toBe('Who do you serve? Tell the provider.');
    expect(referencedScript('Rewrite script 2',[{...draft,content:draft.content+'\n### Spoken script\nAmbiguous.'}])).toBeNull();
  });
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

it('projects only complete opening and adjacent paragraphs for a strict hook edit while retaining original for history pruning',()=>{const opening='Are you unsure what your agency needs next? Start by making the next decision clear.',adjacent='This is a planning exercise, not a promise of clients or guaranteed revenue. It helps you ask a more useful question.';const body=[opening,adjacent,...Array.from({length:8},(_,i)=>('OTHER_BODY_'+i+' '+('A practical explanation helps owners make decisions. '.repeat(12))).trim())].join('\n\n');const source={role:'assistant',content:'## Script 10 — Clear next step\n\nThumbnail: Pick your next step\n\n'+body};const result=referencedScript('Rewrite only the opening hook for script 10 in a warmer, conversational tone. Keep the same point, under 40 words. Return only the hook.',[source])!;expect(result.spoken).toBe(body);expect(result.context).toContain(opening);expect(result.context).toContain(adjacent);expect(result.context).not.toContain('OTHER_BODY_');expect(result.context.length).toBeLessThan(body.length/3);expect(result.openingProjection?.omittedParagraphs).toBe(8);});
it.each(['Quote the opening of script 10 verbatim','Rewrite the entire opening and closing of script 10','Rewrite only the opening of script 10 and audit its claims against sources'])('retains full context when the task is wider than copy-only: %s',task=>{const body='Opening sentence.\n\nFull caveat.\n\nLater body matters.';const result=referencedScript(task,[{role:'assistant',content:'## Script 10 — Title\n\n'+body}]);if(result){expect(result.openingProjection).toBeUndefined();expect(result.context).toContain('Later body matters.');}});
it('supports safely represented ordinals beyond999 and rejects unsafe integers',()=>{expect(referencedScript('Rewrite only the opening hook for script 1000',[{role:'assistant',content:'## Script 1000 — Title\n\nOpening.\n\nCaveat.\n\nRest.'}])?.number).toBe(1000);expect(referencedScript('Rewrite script 9007199254740993',[series])).toBeNull();});
