import {citedConcernTopics} from './script-evidence';

// Resolve process support from the signed, reauthorized cohort. A style
// comparison such as "like you wrote for Home Care" must not change it.
export function clipPractice(brief:string,practice?:string){
 if(!practice||!['NEMT','Home Care'].includes(practice)||!objectionScope(brief,false))return;
 if(/\b(?:only|solely|exclusively|without|ignore|skip|avoid|exclude|do not use|don['’]t use|no (?:other|extra|additional|external)|compare|comparison)\b/i.test(brief))return;
 return practice;
}

// The prior outline sets the agenda, never the factual claims. Only a bounded,
// fully mapped list from the immediate answer may fan out implicit work.
export function outlineScripts(brief:string,history:Parameters<typeof citedConcernTopics>[2],reports:Parameters<typeof citedConcernTopics>[3],chunks:Parameters<typeof citedConcernTopics>[4]){
 if(!/\bscripts\b/i.test(brief)||!/\b(?:these|those|above|previous)\s+(?:(?:client|buyer|sales|prospect|call)\s+)?(?:concerns|objections|pain points|blockers)\b/i.test(brief))return;
 if(brief.length>650||/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|single|couple|few|combined|combine|group|merge|main|instead|only|seconds?|minutes?|words?|versions?|variations?|first|last|pick|choose|except|exclude|rewrite|rework|revise|select|focus)\b/i.test(brief))return;
 const turn=history.at(-1);
 if(turn?.role!=='assistant')return;
 const count=turn.content.split(/\r?\n/).filter(l=>/^\s*(?:[-*•]|\d+[.)])\s+/.test(l)).length;
 if(count<2||count>10)return;
 return citedConcernTopics(brief,count,[turn],reports,chunks);
}

// Generic follow-up clips answer an objection at one stage of the funnel.
// An explicitly requested guide or full VSL still owns its complete contract.
export function objectionScope(brief:string,explicit:boolean){
 if(explicit||!/\bscripts?\b/i.test(brief)||!/\b(?:concerns?|objections?|blockers?|pain points?)\b/i.test(brief)
   ||/\b(?:vsls?|video sales letters?|full funnel|entire framework|full framework|main sales video|all (?:steps|stages)|masterclass)\b/i.test(brief))return '';
 return 'These are standalone objection-response clips for a viewer who already heard the offer. Apply the objection-resolution part of the automatic writing guide to each clip. A full sales-letter introduction, complete funnel and closing proof montage belong to a full VSL. In the spoken script acknowledge the concern, name the mistaken assumption, explain a different approach, demonstrate it with a specific worked example or a concrete comparison the viewer can check, then give a relevant next step. A hypothetical example must be clearly conditional. It demonstrates reasoning only, never customer results. A blank proof slot, unverifiable claim or promise is unacceptable. A Scoring citation establishes the concern only. Cite real product claims separately or omit them. Keep production notes brief and outside the spoken words.';
}
