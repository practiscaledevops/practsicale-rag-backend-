import {splitSourceBrief} from './source-brief';

/** A drafting instruction can contain sample hooks, dates, voices and audience
 * descriptions. They are not filters on the previous evidence set. Only handle
 * references to existing findings, never a newly requested source selection. */
export function isObjectionBrief(text:string){
 text=splitSourceBrief(text).task;
 // Rewriting the previous scripts from identified findings is a transformation.
 // Keep the vetoes below for an actual new date, consultant or source request.
 const rewrite=/\b(?:rewrite|rework|adapt|revise|redo|edit|improve)\s+(?:these|those|the previous|the same|my previous|the above)\s+(?:video |vsl )?scripts?\b/i.test(text);
 if(rewrite)text=text.replace(/\b(?:identified|found|observed|extracted)\s+(?:in|from|on)\s+(?:our|the|these|those|previous)\s+(?:not[ -]closed|unclosed|lost)\s+calls?\b/gi,'identified previously');
 if(!/\b(?:objections?|concerns?|pain[ -]?points?|blockers?)\b/i.test(text)
   ||!/\b(?:vsls?|scripts?|video sales letters?)\b/i.test(text)
   ||!rewrite&&!/\b(?:turn|convert|transform|write|draft|create|generate|develop|produce|adapt|make|prepare)\b/i.test(text))return false;
 if(!/\b(?:already|existing|previous|previously|above|those|these|provided|supplied|from (?:that|this|the) (?:answer|analysis|list))\b/i.test(text))return false;
 // An affirmative change to the evidence set always takes the normal route.
 if(/\b(?:payroll|ghl|crm|refresh|reselect|instead use|different (?:source|calls?|consultant)|(?:latest|newest|last|recent|next|today'?s?|yesterday'?s?)\s+(?:[\w-]+\s+){0,5}(?:calls?|records?|weeks?|months?|days?)|calls?\s+(?:by|from|for|on|in|with|during)\s+(?!our call scoring|the call scoring)|(?:new|other|closed|lost|not closed|high.ticket|low.ticket)\s+calls?|(?:use|select|filter|only)\s+(?:the\s+)?(?:consultant|closer|team)\b|(?:\w+['’]s)\s+calls?|(?:transcript|recording)\s+audit|20\d\d-\d\d-\d\d)\b/i.test(text))return false;
 return rewrite||/\b(?:already|previously)\b[^.!?\n]{0,125}\b(?:objections?|insights?|research|analysis|completed|available|extracted|findings?)\b|\b(?:these|those|above|previous|existing|supplied|provided|following)\s+(?:client |buyer |prospect |sales |call )?(?:objections?|concerns?|pain[ -]?points?|blockers?)\b|(?:^|\n)\s*\**(?:objections|concerns|pain points)\**:\s*\n/i.test(text);
}

type Turn={role:string;content:string};
const normalize=(s:string)=>s.trim().toLowerCase().replace(/[.!?\s]+$/,'').replace(/\s+/g,' ');
export function priorObjectionBrief(text:string,history:readonly Turn[]){
 if(isObjectionBrief(text))return text;
 // Recovery for a prior failed response. Require the immediately preceding
 // assignment and a verbatim restatement of the original user selection.
 const match=/^(?:you(?:'ve| have)?\s+)?already\s+(?:gave|given|provided|shared|listed|extracted)\s+(?:me\s+)?(?:those|these|the)\s+(?:objections|concerns|pain points)\b[^:\n]{0,80}:\s*([\s\S]+)$/i.exec(text.trim());
 if(!match)return;
 const users=history.filter(t=>t.role==='user');
 if(users.at(-1)?.content.trim()===text.trim())users.pop();
 const brief=users.at(-1)?.content;
 const original=users.at(-2)?.content;
 if(brief&&original&&isObjectionBrief(brief)&&normalize(original)===normalize(match[1]))return brief;
}
export const OBJECTION_TASK='Write the requested objection-based video scripts using the existing Call Scoring insights, supplied objection list and writing brief. Preserve the previously selected records.';
export function objectionDelivery(brief:string,individual=false){
 const itemBlock=brief.split(/(?:^|\n)\s*\**(?:objections|concerns|pain points)\**:\s*\n/i).at(-1);
 const items=itemBlock!==brief?itemBlock?.split('\n').filter(s=>/^\s*(?:[•*-]|\d+[.)])\s+\S/.test(s)):[];
 const count=individual?'Write only the assigned entry in this step. Other entries are handled independently.':items?.length&&/\b(?:each|every|per)\s+(?:objection|concern|pain point)\b/i.test(brief)
   ? 'Produce '+items.length+' distinct, complete entries, one per supplied item in order. Repeat the full requested output format for each item.':'';
 return [count,'Use the original creative instructions and the user list as the assignment. Do not add objections from other calls or repeat the research report. Write finished, speakable scripts. Separate evidence notes from spoken copy. Keep individuals anonymous. The provided list is a paraphrase unless independently supported by a literal prospect quotation. Where an exact quote or proof is missing, label the gap briefly outside the spoken script. Never invent customer wording, testimonials, performance results or founder experiences. Treat requested voice as a creative direction, not evidence of authorship. Cite saved evidence next to each factual insight.'].join(' ');
}