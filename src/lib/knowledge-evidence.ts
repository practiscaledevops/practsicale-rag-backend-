/** Being retrievable is not proof that a teaching was tested or approved. */
export interface EvidenceObject {
 status:string;internal_validation:string;effective_from:string|null;effective_until:string|null;
 intelligence_class?:string;ref?:string;name?:string;version?:number;
}
export function eligibleKnowledge(o:EvidenceObject,timeScope:'current'|'historical'|'any'='any',now=Date.now()):boolean {
 if(o.internal_validation==='rejected'||o.status==='deleted'||o.status==='rejected')return false;
 if(timeScope==='historical')return o.status!=='draft';
 if(o.status!=='active')return false;
 const from=o.effective_from?Date.parse(o.effective_from):null,to=o.effective_until?Date.parse(o.effective_until):null;
 if(from!==null&&(!Number.isFinite(from)||from>now))return false;
 if(to!==null&&(!Number.isFinite(to)||to<now))return false;
 return true;
}
export function evidenceLabel(o:EvidenceObject):string {
 return [o.ref??'Company document',o.name??'',o.intelligence_class??'',o.version?'version '+o.version:'',
  'status '+o.status,'internal validation '+o.internal_validation,
  o.intelligence_class==='playbook'&&o.internal_validation!=='validated'?'Source teaching; not verified PractiScale results':'Use within its recorded scope'].filter(Boolean).join(' · ');
}
