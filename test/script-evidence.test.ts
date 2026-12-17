import {it,expect} from 'vitest';
import {agendaEvidence,writingEvidence} from '@/lib/script-evidence';
const sections=[
 ['b','QA SUMMARY','Buyer detail'],['h','Other local heading','Do not omit'],
 ['f','ALL FIXES','specialist paperwork'],['g','PHASE SCORECARD','budget investment'],
 ['i','TOP 3 STRENGTHS','qualification examples'],['p','TOP 3 PRIORITIES','language examples']
];
const chunks=sections.map(([id,,content])=>({id,document_id:'r',source_type:'call_score' as const,content}));
const reports=[{callId:'c',reportId:'r',metadata:{},selectedCall:{date:'2026-11-01'},sections:sections.map(([id,heading])=>({id,heading}))}];
it('plans from all selected calls and refuses incomplete or mismatched evidence',()=>{
 const selection=[...reports,{callId:'d',reportId:'s',metadata:{},selectedCall:{},sections:[{id:'q',heading:'Root cause'}]}];
 const both=[...chunks,{id:'q',content:'A different buyer',document_id:'s',source_type:'call_score' as const}];
 const plan=agendaEvidence(selection,both);
 expect(plan).toContain('Buyer detail');
 expect(plan).toContain('A different buyer');
 expect(plan).not.toContain('specialist paperwork');
 expect(agendaEvidence(selection,chunks)).toBeUndefined();
 expect(agendaEvidence(selection,both.map(c=>({...c,document_id:'r'})))).toBeUndefined();
 expect(agendaEvidence(selection,both.map(c=>c.id==='q'?{...c,content:' '}:c))).toBeUndefined();
});
it('keeps the full buyer observations and original citations while ranking supplementary sections separately',()=>{
 const snapshot=JSON.stringify(chunks);
 const render=writingEvidence(reports,chunks)!;
 const copy=render('Paperwork and capacity');
 expect(copy).toContain('[f]\nspecialist paperwork');
 expect(copy).toContain('[b]\nBuyer detail');
 expect(copy).toContain('[h]\nDo not omit');
 expect(copy).toContain('2026-11-01');
 expect(copy).not.toContain('budget investment');
 expect(render('Investment')).toContain('budget investment');
 expect(JSON.stringify(chunks)).toBe(snapshot);
});
it('falls back to full scope when the map is incomplete or contains a wrong report',()=>{
 expect(writingEvidence(reports,chunks.slice(1))).toBeUndefined();
 expect(writingEvidence(reports,[...chunks,chunks[0]])).toBeUndefined();
 expect(writingEvidence(reports,chunks.map(c=>({...c,document_id:'other'})))).toBeUndefined();
 expect(writingEvidence(reports.map(r=>({...r,sections:r.sections.slice(1)})),chunks.slice(1))).toBeUndefined();
});
it('includes every selected call even if only one has topical terms',()=>{
 const view=writingEvidence([...reports,{callId:'d',reportId:'s',metadata:{},selectedCall:{},sections:[{id:'q',heading:'Root cause'}]}],
   [...chunks,{id:'q',content:'A different buyer',document_id:'s',source_type:'call_score'}])!;
 expect(view('budget')).toContain('[q]\nA different buyer');
});