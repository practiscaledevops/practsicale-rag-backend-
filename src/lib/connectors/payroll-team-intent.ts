/** A delivery audience does not request current Payroll team records. Routing only. */
export function payrollTeamDataRequested(query:string):boolean {
 if(!/\bteams?\b/i.test(query))return false;
 const delivery=/\b(coach(?:ing)?|drills?|exercises?|role[ -]?plays?|training|scripts?|videos?|emails?|messages?|talk tracks?)\b/i.test(query);
 if(!delivery)return true;
 // These requests genuinely need a source report, even when they also ask for coaching.
 if(/\b(payroll|salespayroll|rosters?|headcount|membership|revenues?|sales|closings?|salary|salaries|payslips?|commissions?|earnings?|dials?|show[ -]?rate|show[ -]?ups?|no[ -]?shows?|appointments?)\b/i.test(query))return true;
 if(/\b(?:which|best|top|highest|lowest|rank(?:ing)?|compare|list|name|count)\s+(?:(?:current|active|all|the|our)\s+){0,3}teams?\b|\bteams?\s+(?:performance|perform(?:s|ed|ing)?|rank(?:ing)?|leaders?|members?|names?|structure)\b|\b(?:how many|who (?:is|are))\b[^.!?\n]{0,60}\bteams?\b/i.test(query))return true;
 // Preserve explicitly named team scope, not common words after an audience noun.
 const named=/\bteam\s+([a-z][a-z'-]*)/ig;let match:RegExpExecArray|null;
 while((match=named.exec(query)))if(!/^(?:one|two|three|four|five|a|an|the|our|my|your|their|same|this|that|these|those|all|both|each|every|some|another|new|coaching|drill|exercise|training|role|script|video|message|email|to|for|with|using|based|addressing|on|in|from|about|and|or|by|as|is|are|should|can|needs?|has|have|will|would|must|could|how|what|which|who|why|when)$/i.test(match[1]))return true;
 return false;
}
