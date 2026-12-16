export type RosterStatus='active'|'inactive'|'all';
/** Current source employee status only, never a historical-role reconstruction.
 * Headcount defaults to active; tracked activity preserves its all-status default. */
export function rosterStatusSelection(query:string,fallback:RosterStatus):RosterStatus{
 for(const q of query.split('Follow-up requested:').reverse()){
 if(/\b(?:all (?:employee |employment |roster )?statuses|regardless of (?:their )?status|(?:both )?active and inactive|includ(?:e|ing) (?:the )?inactive)\b/i.test(q))return 'all';
 if(/\b(?:not|exclude|excluding|without) (?:the )?inactive\b/i.test(q))return 'active';
 const role='(?:setters?|consultants?|closers?|employees?|people|staff)';
 const modifier='(?:(?:payroll|appointment|sales|current)\\s+){0,3}';
 if(new RegExp('\\binactive\\s+'+modifier+role+'\\b|\\b'+role+'\\s+(?:(?:who|that)\\s+are\\s+|with\\s+(?:an?\\s+)?(?:employment\\s+)?status\\s+)?inactive\\b','i').test(q))return 'inactive';
 if(new RegExp('\\bactive\\s+'+modifier+role+'\\b|\\b'+role+'\\s+(?:(?:who|that)\\s+are\\s+|with\\s+(?:an?\\s+)?(?:employment\\s+)?status\\s+)?active\\b','i').test(q))return 'active';
 }
 return fallback;
}
export function matchesRosterStatus(status:string,selection:RosterStatus){return selection==='all'||status.trim().toLowerCase()===selection;}
