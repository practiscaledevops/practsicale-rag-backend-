/** Repair representation errors only: every accepted quote is still literal source text. */
export function recoverLiteralQuote(quote:string,content:string,reportedMetadata=false):string|null {
 if(content.includes(quote))return quote;
 if(reportedMetadata){
  try{
   const requested=JSON.parse('{'+quote+'}'),source=JSON.parse(content);
   const entries=Object.entries(requested);
   if(entries.length&&entries.every(([key,value])=>Object.hasOwn(source,key)&&JSON.stringify(source[key])===JSON.stringify(value)))return content;
  }catch{/* Not a reordered subset of actual JSON fields. */}
 }
 const pieces=quote.split(/\s*(?:\.{3}|…)\s*/);
 if(pieces.length<2||pieces.length>4||pieces.some(p=>p.length<8))return null;
 const escape=(v:string)=>v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const pattern=new RegExp(pieces.map(escape).join('[\\s\\S]{0,1200}?'),'g');
 const matches=[...content.matchAll(pattern)];
 return matches.length===1&&matches[0][0].length<=2000?matches[0][0]:null;
}
