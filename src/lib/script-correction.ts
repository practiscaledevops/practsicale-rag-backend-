import {readScript} from './script-series';



/** Apply only small, unambiguous in-line corrections to an unpublished draft.
 * No markup, section moves, citation changes or model-approved self-edits.
 * The result is another candidate and must pass all publication gates. */
export function correctedScript(draft:string,edits:unknown){
 if(!Array.isArray(edits)||!edits.length||edits.length>3)return;
 const before=readScript(draft);
 if(!before)return;
 const changes:{start:number;end:number;text:string}[]=[];
 for(const pair of edits){
  if(!pair||typeof pair!=='object')return;
  const {find,replace}=pair;
  if(typeof find!=='string'||typeof replace!=='string'||!find.trim()||!replace.trim()||
     find===replace||find.length>220||replace.length>240||/[\r\n<>[\]{}#\p{Cc}\u202a-\u202e\u2066-\u2069]|https?:|www\.|@|`/iu.test(find+replace))return;
  const start=draft.indexOf(find);
  if(draft.lastIndexOf("[",start)>draft.lastIndexOf("]",start))return;
  if(start<=draft.indexOf('\n')||start!==draft.lastIndexOf(find))return;
  changes.push({start,end:start+find.length,text:replace});
 }
 changes.sort((a,b)=>b.start-a.start);
 let text=draft,end=draft.length;
 for(const change of changes){
  if(change.end>end)return;
  text=text.slice(0,change.start)+change.text+text.slice(change.end);
  end=change.start;
 }
 const after=readScript(text);
 if(!after||after.title!==before.title||Math.abs(after.words-before.words)>Math.max(5,before.words*.15))return;
 return text;
}
