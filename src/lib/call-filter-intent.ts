// Resolve independent selection fields before extracting people. A recognised
// category or practice cannot simultaneously be a consultant candidate.
export const classifiedTickets = ['low_ticket', 'high_ticket'] as const;
export type TicketScope = typeof classifiedTickets[number] | 'both';
const practices = [
  ['NEMT', /\bnemt\b/gi],
  ['Home Health', /\bhome[-\s]*health\b/gi],
  ['Home Care', /\bhome[-\s]*care\b/gi],
  ['Assisted Living', /\bassisted[-\s]*living\b/gi],
  ['Phlebotomy', /\bphlebotomy\b/gi],
] as const;

const ticket = /\b(low|high)[-\s]*tickets?\b|\b(lt|ht)\b/gi;
const coordinated = /\b(low|high)\s*(?:and|or|&|\/|\+)\s*(high|low)[-\s]*tickets?\b/gi;

// Keep count detection and short follow-up routing on the same vocabulary
// as the database filter. Only normalize conjunctions between ticket labels.
export function normalizeTicketLinks(text:string) {
  return text.replace(/\b(ht|lt|(?:high|low)[- ]?tickets?|high|low)\s*[&/+]\s*(?=(?:lt|ht|high|low)\b)/gi,'$1 and ');
}

export function isSelectionChange(text:string) {
  const {ticketCategory, people, practiceType} = callDimensions(text);
  if (!ticketCategory && !practiceType) return false;
  return !people.replace(/\bboth\s+ticket\s+(?:types|tiers|categories)\b/gi,' ')
    .replace(/\b(?:please|give|show|get|me|only|just|now|and|or|calls?|niche|what|about|for|from|do|the|same|with|instead|in|switch|to|analy[sz]e)\b/gi,' ')
    .replace(/[\s|&/+.!?]/g,'');
}

export function callDimensions(text: string) {
  let practiceType: string | undefined;
  // Keep a separator so "calls from Home Care by James" never becomes
  // "calls from by James" during the independent name extraction pass.
  let people = text;
  for (const [name, pattern] of practices) {
    people = people.replace(pattern, () => { practiceType ??= name; return ' | '; });
  }
  if (!practiceType && /\bother\s+(?:practice|calls?|type|prospects?)\b|\b(?:practice(?:\s*type)?|type)\s*:?\s*other\b/i.test(text)) practiceType = 'Other';

  const categories = new Set<TicketScope>();
  // "calls with a breakdown of HT and LT closings" asks for columns.
  const selection = text.split(/\b(?:with|include|including|showing)\s+(?:(?:a|the)\s+)?(?:breakdown|columns?|follow[- ]?ups?)\b/i)[0];
  const add = (value: string) => categories.add(/^(?:low|lt)$/i.test(value) ? 'low_ticket' : 'high_ticket');
  for (const match of selection.matchAll(coordinated)) { add(match[1]); add(match[2]); }
  for (const match of selection.matchAll(ticket)) add(match[1] || match[2]);
  const both = categories.size === 2 || /\bboth\s+ticket\s+(?:types|categories|tiers)\b/i.test(selection);
  const ticketCategory: TicketScope | undefined = both ? 'both' : [...categories][0];
  people = people.replace(coordinated,' | ').replace(ticket, ' | ');
  return {practiceType,ticketCategory,people};
}

export function ticketSummary(cards: readonly {closingType?: string}[]) {
  const high = cards.filter(c => c.closingType === 'High Ticket').length;
  const low = cards.filter(c => c.closingType === 'Low Ticket').length;
  const unknown = cards.length - high - low;
  return cards.length+' calls · '+high+' high ticket · '+low+' low ticket'+(unknown?' · '+unknown+' unclassified':'');
}
