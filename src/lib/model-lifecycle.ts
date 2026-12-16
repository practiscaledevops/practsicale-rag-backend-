// Exact observed retired IDs only; preserve historical identifiers, never silently remap.
const RETIRED:Readonly<Record<string,string>>={
 'gpt-5':'GPT-5 is unavailable: the provider reports this model is deprecated. Choose an enabled model to continue; your conversation is preserved.',
};
export function retiredModelReason(id:string|undefined|null):string|undefined{return id?RETIRED[id.trim().toLowerCase()]:undefined;}
export class ModelRetiredError extends Error {readonly code='MODEL_RETIRED';constructor(readonly modelId:string){super(retiredModelReason(modelId)??'This model is unavailable. Choose an enabled model to continue.');this.name='ModelRetiredError';}}
export function assertModelNotRetired(id:string):void{if(retiredModelReason(id))throw new ModelRetiredError(id);}
export function catalogAvailability(id:string,configured:boolean):{status:'available'|'unavailable';reason?:string}{const reason=retiredModelReason(id);return reason?{status:'unavailable',reason}:configured?{status:'available'}:{status:'unavailable',reason:'no api key'};}
