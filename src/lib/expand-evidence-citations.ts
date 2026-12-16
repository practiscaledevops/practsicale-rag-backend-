/** Use the same unique UUID-prefix convention as validateCitations. No
 * source text, quotes, Markdown links or ambiguous IDs are rewritten. */
export function expandEvidenceCitations(answer:string,ids:string[]):string{
  const unique=new Map<string,string|null>();
  for(const id of new Set(ids)){
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))continue;
    const key=id.slice(0,8).toLowerCase();
    unique.set(key,unique.has(key)?null:id);
  }
  return answer.replace(/\[([a-f0-9]{8})\](?!\()/gi,(raw,key:string)=>{
    const resolved=unique.get(key.toLowerCase());
    return resolved?'['+resolved+']':raw;
  });
}
