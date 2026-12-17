import {describe,it,expect,vi} from 'vitest';
import {orderedTopics,readScript,timedScriptSeries,writeScriptSeries} from '@/lib/script-series';

const draft=(n:number,words=700,marker='')=>({
  text:'A question for audience '+n+'\n<spoken>\n'+Array.from({length:words},(_,j)=>marker+'item'+n+'word'+j).join(' ')+'\n</spoken>\nEvidence note',
  finishReason:'stop',
});
const setup=()=>{
  const published:string[]=[];
  const controller=new AbortController();
  const verify=vi.fn(async(_text:string)=>({checked:true,grounded:true,unsupported:[] as string[]}));
  const args={signal:controller.signal,spec:{count:10,minutes:5},deadline:Date.now()+245000,
    verify,issues:(_text:string)=>[] as string[],progress:vi.fn(),publish:(text:string)=>published.push(text)};
  return {args,controller,published};
};
const indexOf=(task:string)=>Number(/Write only script (\d+) of/.exec(task)?.[1]??0);
const plan={text:Array.from({length:10},(_,i)=>'New angle '+i).join('\n'),finishReason:'stop'};

it('skips a second plan on a complete cited outline and removes redundant numbering before verification',async()=>{
 const {args,published}=setup();
 const result=await writeScriptSeries({...args,spec:{count:2,minutes:5},citedTopics:['Budget','Verification'],generate:async(task)=>{
  const i=indexOf(task);
  expect(i).toBeGreaterThan(0);
  expect(task).toContain(i===1?'Budget':'Verification');
  const d=draft(i);
  return {...d,text:'Script '+i+' of 2: '+d.text};
 }});
 expect(result.verified).toBe(2);
 expect(published[1]).toContain('## Script 2 — A question for audience 2');
 expect(args.verify.mock.calls.some(([t])=>t.includes(' — Script '))).toBe(false);
});
it('requests only the previous concerns from the planner when rewriting a grounded analysis',async()=>{
  const {args}=setup();
  const tasks:string[]=[];
  const result=await writeScriptSeries({...args,concernsOnly:true,generate:async(task,_limit,_signal,_topic,planning)=>{
    if(planning){tasks.push(task);return plan;}
    return draft(indexOf(task));
  }});
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toContain('previously identified buyer concern per line');
  expect(result.verified).toBe(10);
});
it('uses a complete explicit topic list without planning, releasing each checked script before a slower review',async()=>{
  const {args,published}=setup();
  let unblock!:()=>void;
  const gate=new Promise<void>(resolve=>{unblock=resolve});
  const live:number[]=[];
  const result=await writeScriptSeries({...args,spec:{count:2,minutes:5},brief:'Write two scripts. Topics in order:\n1. Discussion\n2. Follow-up',
    generate:async(task,_limit,_signal,_topic,planning)=>{
      expect(planning).toBe(false);
      const i=indexOf(task);
      expect(task).toContain(i===1?'"Discussion"':'"Follow-up"');
      return draft(i);
    },
    verify:async(text,_signal,assignment)=>{
      expect(assignment).not.toMatch(/write only/i);
      expect(assignment).toContain('Batch position: script');
      if(text.includes('## Script 1 '))await gate;
      return {checked:true,grounded:true,unsupported:[]};
    },
    onVerified:n=>{
      if(n===2){expect(published).toHaveLength(0);unblock();}
      live.push(n);
    },
  });
  expect(live).toEqual([2,1]);
  expect(published[0]).toContain('### Spoken script');
  expect(published[1]).toContain('### Production notes');
  expect(result.verified).toBe(2);
  expect(published.map(s=>s.trim().slice(0,11))).toEqual(['## Script 1','## Script 2']);
});
it('keeps planning for instructions, ambiguous, duplicate or incomplete lists',()=>{
  for(const task of ['1. A\n2. B','Topics in order:\n1. A','Topics in order:\n2. A\n1. B','Topics in order:\n1. A\n2. a!','Topics in order:\n1. A\n2. B\nOther details'])
    expect(orderedTopics(task,2)).toBeUndefined();
});

describe('timed script requests',()=>{
  it.each(['generate 10 video scripts 5 minutes','Write ten five-minute YouTube scripts','From our last 3 calls, create 10 distinct ready-to-record video scripts of 5 mins each'])('separates requested output count and duration from call filters: %s',request=>{
    expect(timedScriptSeries(request)).toEqual({count:10,minutes:5});
  });
  it.each(['Create one 5 minute script from the latest 10 calls','Write 10 hooks for a 5 minute video script','write 10 video scripts 5 minutes combined','Do not generate 10 video scripts 5 minutes','Review 10 five-minute scripts','Write 10 scripts 1.5 minutes each','write 8-10 scripts 5 minutes','Write 10 video scripts 5 minutes with 300 words total','Rewrite script 10 for 5 minutes','Write 10 video script ideas for 5 minutes'])('does not multiply a different brief: %s',request=>{
    expect(timedScriptSeries(request)).toBeNull();
  });
  it('counts spoken text only and rejects ambiguous boundaries',()=>{
    expect(readScript(draft(1,659).text)?.words).toBe(659);
    expect(readScript(draft(1).text+'\n<spoken>extra</spoken>')).toBeNull();
    expect(readScript('Title\n<spoken>Speech [not-a-source]</spoken>')).toBeNull();
  });
});
it('checks ten items individually, corrects just one and publishes in order with bounded concurrency',async()=>{
  const {args,published}=setup();
  let active=0,peak=0;
  const live=new Map<number,string>();
  const calls=Array(11).fill(0);
  const result=await writeScriptSeries({...args,onVerified:(number,total,text)=>{
    expect(total).toBe(10);
    expect(live.has(number)).toBe(false);
    live.set(number,text);
  },generate:async task=>{
    const i=indexOf(task);calls[i]++;
    if(!i)return plan;
    active++;peak=Math.max(active,peak);
    if(i===1)await new Promise(resolve=>setImmediate(resolve));
    else await Promise.resolve();
    active--;
    return i===2&&calls[i]===1?draft(i,310,'short'):draft(i);
  }});
  expect(peak).toBe(4);
  expect([...live.keys()][0]).not.toBe(1);
  expect(live.size).toBe(10);
  expect(published.map(s=>s.trim())).toEqual(Array.from({length:10},(_,i)=>live.get(i+1)));
  expect(result).toEqual({verified:10,retries:1,words:Array(10).fill(700)});
  expect(calls).toEqual([1,1,2,1,1,1,1,1,1,1,1]);
  expect(args.verify).toHaveBeenCalledTimes(10);
  expect(published.join('')).not.toContain('shortitem');
  expect(published.map(s=>s.trim().split(' — ')[0])).toEqual(Array.from({length:10},(_,i)=>'## Script '+(i+1)));
});
it('never releases a factual failure, false citation, incomplete text or unsupported result as verified',async()=>{
  const {args,published}=setup();
  args.issues=text=>text.includes('badcitation')?['bad citation']:[];
  args.verify.mockImplementation(async text=>({checked:!text.includes('unavailable'),grounded:!text.includes('unsafe'),unsupported:text.includes('unsafe')?['unsupported']:[]}));
  const result=await writeScriptSeries({...args,generate:async task=>{
    const i=indexOf(task);
    if(!i)return plan;
    if(i===2)return {...draft(i,700,'clipped'),finishReason:'length'};
    return draft(i,700,({1:'unsafe',3:'badcitation',4:'unavailable'} as Record<number,string>)[i]);
  }});
  expect(result.verified).toBe(6);
  expect(published.join('')).not.toMatch(/unsafe|badcitation|clipped|unavailable/);
  expect(published.join('')).toContain('6 of 10 scripts verified');
  expect(published.join('')).toContain('1, 2, 3, 4');
});
it('recovers a per-item timeout without restarting the series',async()=>{
  const {args}=setup();
  let attempts=0;
  const result=await writeScriptSeries({...args,generate:async task=>{
    const i=indexOf(task);
    if(i===4&&!attempts++)throw new DOMException('timeout','TimeoutError');
    return i?draft(i):plan;
  }});
  expect(result.verified).toBe(10);
  expect(result.retries).toBe(1);
});
it('propagates Stop to every worker and never releases abandoned text',async()=>{
  const {args,controller,published}=setup();
  let starts=0;
  await expect(writeScriptSeries({...args,generate:async (task,_limit,signal)=>{
    if(!indexOf(task))return plan;
    if(++starts===4)controller.abort();
    await Promise.resolve();
    signal.throwIfAborted();
    return draft(3);
  }})).rejects.toHaveProperty('name','AbortError');
  expect(starts).toBe(4);
  expect(published).toEqual([]);
});
