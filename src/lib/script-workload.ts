export type ScriptSpec = { count: number; minutes: number };
const numberNames = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const numeric = (s:string) => Number(s) || numberNames.indexOf(s);

/** Apply only to an explicit request for several complete timed scripts. Never
 * derive output count from call counts, ordinal edits, or the minutes field. */
export function scriptWorkload(request: string, allowUntimed=true): ScriptSpec|null {
  // In conversational Urdu, "5 5 minutes" means five minutes each.
  // Only normalize a repeated duration after the noun, never the script count.
  const task = request.toLowerCase().replace(/[‐‑–—-]/g,' ')
    .replace(/(\bscripts?\s+(?:of\s+)?)(\d{1,2})\s+\2(?=\s*min(?:ute)?s?\b)/g,'$1$2');
  if (/\b(?:do not|don't|no need to|instead of|avoid|without)\s+(?:writing|generating|write|generate|creating|create)\b|\b(?:total|combined|altogether|in all|per minute|wpm|words?|seconds?|secs?)\b|\b(?:ideas?|outlines?|topics?|hooks?)\s+only\b/.test(task)) return null;
  if (/\b\d+\s*(?:[-–—]|to)\s*\d+\b/i.test(request))return null;
  const item = /\b(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*min(?:ute)?s?\s+)?(?:(?:distinct|unique|complete|different|separate|full|length|ready to record|short|youtube|video|ad|sales|vsl|reel|long|form|\d+\s*min(?:ute)?s?)\s+){0,7}scripts?\b/.exec(task);
  const duration = [...task.matchAll(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*min(?:ute)?s?\b/g)];
  if (!item || duration.length>1 || (!duration.length&&!allowUntimed) || !/\b(?:write|give|make|produce|draft|generate|create|prepare|develop|compose|turn|convert|transform|likho|banao|likh do|bana do|likh kar do|likh k do)\b/.test(task)) return null;
  if (/scripts?\s+(?:ideas?|outlines?|topics?|hooks?)\b/.test(task)||duration.length&&/\d[.,]\d/.test(task.slice(Math.max(0,duration[0].index!-2),duration[0].index!+1))) return null;
  const count=numeric(item[1]),minutes=duration.length?numeric(duration[0][1]):0;
  if(!duration.length&&count>=2&&count<=12&&!/\b(?:hour|hours|minute|minutes|mins)\b/.test(task))return {count,minutes:0};
  return count>=2 && count<=12 && minutes>=1 && minutes<=10 && count*minutes>=8 && count*minutes<=120 ? {count,minutes}:null;
}

export function timedScriptSeries(request:string){return scriptWorkload(request,false);}
