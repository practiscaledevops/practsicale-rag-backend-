import {z} from 'zod';
type Report={report:string;from:string;through:string;date_basis:string;fetched_at:string;source:'Sales Payroll';complete:true;warnings:string[];data?:unknown};
const dayData=z.object({date:z.string(),counts:z.record(z.number().int().safe().nonnegative()),unmeasurable:z.number().int().safe().nonnegative()});
export function attendanceDates(from:string,through:string){
 const valid=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 if(!valid(from)||!valid(through)||from>through)throw Error('Invalid attendance date range');
 const dates:string[]=[];for(let stamp=Date.parse(from);stamp<=Date.parse(through);stamp+=86400000){if(dates.length>=366)throw Error('Attendance range exceeds 366 calendar days');dates.push(new Date(stamp).toISOString().slice(0,10));}return dates;
}
/** The source attendance contract is one calendar day. Fetch every requested
 * day with bounded concurrency; a missing day fails the complete range. */
export async function readAttendanceRange(from:string,through:string,readDay:(day:string,signal:AbortSignal)=>Promise<Report>,signal:AbortSignal):Promise<Report>{
 const dates=attendanceDates(from,through),days:ReturnType<typeof dayData.parse>[]=new Array(dates.length),reports:Report[]=new Array(dates.length),stop=new AbortController(),runSignal=AbortSignal.any([signal,stop.signal]);let next=0;
 try{await Promise.all(Array.from({length:Math.min(6,dates.length)},async()=>{for(;;){runSignal.throwIfAborted();const index=next++;if(index>=dates.length)return;const date=dates[index],report=await readDay(date,runSignal),data=dayData.parse(report.data);if(!report.complete||report.report!=='attendance'||report.from!==date||report.through!==date||data.date!==date)throw Error('Attendance day scope or coverage changed');days[index]=data;reports[index]=report;}}));}catch(error){stop.abort();throw error;}
 if(days.filter(Boolean).length!==dates.length)throw Error('Attendance range incomplete');
 const counts:Record<string,number>={};let unmeasurable=0;
 for(const day of days){for(const [state,count]of Object.entries(day.counts)){counts[state]=(counts[state]??0)+count;if(!Number.isSafeInteger(counts[state]))throw Error('Attendance aggregate exceeds safe count');}unmeasurable+=day.unmeasurable;}
 return {...reports[0],from,through,date_basis:'Payroll attendance days; aggregated counts are person-day states, not unique people',fetched_at:reports.map(r=>r.fetched_at).sort().at(-1)!,warnings:[...new Set(reports.flatMap(r=>r.warnings)),'Every requested day was read. Repeated people across days are counted once per day; not scanned does not establish absence.'],data:{units:'person_days',days:days.length,daily:days,counts,unmeasurable}};
}
