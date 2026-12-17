// A title is a search hint, never evidence. Only the indexed document can
// supply sections. Keep generic requests on ordinary ranked retrieval.
const words=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const base=(s:string)=>words(s).replace(/^(?:the |our )+/,'').replace(/ (framework|playbook|method|guide)$/,'');
const generic=/^(?:the|a|an|our|my|your|their|new|best|same|this|these|that|previous|above|right|relevant|available|appropriate|most|saved|internal|company|official|writing|sales|marketing|email|video|script|copy|ad|vsl|content|rag|brain|provided|only|any|all|latest|effective|framework|playbook|for|from|in|on|and|or|of|to|with|using|based)$/;
export function catalogHint(task:string){
 const hit=/\b(?:using|use|apply|applying|following|follow|based on|according to|explain|summarize|with|from)\s+(?:(?:the|our)\s+)?(?:((?:framework|playbook|method|guide))\s+["“]([^"”\n]{3,140})["”]|["“]([^"”\n]{3,140})["”]\s+(?:framework|playbook|method)\b|([\p{L}\p{N}][\p{L}\p{N} -]{2,85}?)\s+(?:framework|playbook)\b)/iu.exec(task);
 if(!hit||/\b(?:skip|ignore|avoid|without|not|don't|never|exclude)\b[^.!?\n]{0,32}$/i.test(task.slice(0,hit.index)))return null;
 const title=base(hit[2]||hit[3]||hit[4].split(/\b(?:using|use|apply|follow|based on|according to|with)\s+/i).at(-1)!);
 if(!title||/\b[a-z]{2,8}-\d{3,6}\b/i.test(hit[0]))return null;
 const keys=title.split(' ').filter(t=>!generic.test(t)&&/^[a-z0-9]{3,35}$/.test(t));
 if(!keys.length||(!hit[2]&&!hit[3]&&keys.length<2&&!/\b[A-Z]{3,10}\b/.test(hit[4])))return null;
 return {title,anchor:keys.sort((a,b)=>b.length-a.length)[0]};
}
export function catalogMatch<T extends {name:string}>(hint:NonNullable<ReturnType<typeof catalogHint>>,rows:T[]){
 const exact=rows.filter(row=>base(row.name)===hint.title);
 const candidates=exact.length?exact:rows.filter(row=>base(row.name.split(/[:(—–]/,1)[0])===hint.title);
 return candidates.length===1?candidates[0]:null;
}
