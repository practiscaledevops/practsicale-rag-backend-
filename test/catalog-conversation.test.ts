import {describe,it,expect} from 'vitest';
import {catalogHint,catalogMatch} from '@/lib/catalog-method';
import {resumeBrief,sourceProblem,sourceRetry,sourceBrief} from '@/lib/source-brief';
import {conversationWork} from '@/lib/conversation-work';

const user=(content:string)=>({role:'user',content});
const assistant=(content:string)=>({role:'assistant',content});
describe('Use the existing catalog across domains',()=>{
 it.each([
  ['Using the Systems Grid framework, design a checklist','Systems Grid: 6×5 Business Systemization Framework'],
  ['Apply the Personal Brand Building Framework to a school principal','Personal Brand Building Framework (5-Step)'],
  ['Write a post with examples using the THBM LinkedIn Post framework.','THBM LinkedIn Post Framework'],
  ['Explain the playbook "A Better Brand".','A Better Brand'],
  ['Follow the “Team Energy” method','Team Energy'],
 ])('matches a specific title without hardcoded codes for %s',(task,name)=>{
  const hint=catalogHint(task)!;
  expect(hint.anchor).toMatch(/^[a-z0-9]{3,35}$/);
  expect(catalogMatch(hint,[{name:'Unrelated'},{name}])).toEqual({name});
  expect(catalogMatch(hint,[{name},{name}])).toBeNull();
  expect(catalogMatch(hint,[{name:'Other '+name}])).toBeNull();
 });
 it.each(['Use our best available framework','Do not use the Systems Grid framework','Using these same calls write copy','Use OPS-003 framework','Follow the VSL framework'])('keeps generic and excluded requests off the title path for %s',q=>{
  expect(catalogHint(q)).toBeNull();
 });
 it('preserves the method through consecutive edits until a switch',()=>{
  const q='Use the Systems Grid framework to design a handoff';
  const h=[user(q),assistant('Draft'),user('Shorter!'),assistant('Short draft')];
  expect(sourceBrief('Warmer, please',h).prior).toBe(q);
  expect(sourceBrief('Ab isko simple karo',h).prior).toBe(q);
  expect(sourceBrief('Use the Hiring Loop framework for this',h).prior).toBe('');
  expect(sourceBrief('What were our sales?',h).prior).toBe('');
 });
 it('rebuilds a corrected brief only within its clarification turns',()=>{
  const q='Use OPS-999 to write an onboarding checklist.';
  const h=[user(q),assistant(sourceProblem+' Send the corrected source code.')];
  expect(resumeBrief([...h,user(sourceRetry),h[1],user('Use ops-003')]).at(-1)?.content).toBe(q.replace('999','003'));
  expect(resumeBrief([user(q),assistant('ok'),user('OPS-003')]).at(-1)?.content).toBe('OPS-003');
  expect(resumeBrief([user(q+' Use OPS-001 too.'),h[1],user('OPS-003')]).at(-1)?.content).toBe('OPS-003');
  expect(h[0].content).toBe(q);
 });
 it('separates open-ended ideation from company facts',()=>{
  const q='Five taglines for a bakery';
  const h=[user(q),assistant('Crust and crumb')];
  expect(conversationWork(q,[]).general).toBe(true);
  expect(conversationWork('Warmer, please',h)).toMatchObject({general:true,draft:expect.stringContaining('Crust and crumb')});
  expect(conversationWork('Give me three hooks for a pottery class',h).draft).toBe('');
  const translated=(q:string,a:string)=>conversationWork('Ab isko Roman Urdu mein likho',[user(q),assistant(a)]).general;
  expect(translated(q,'Sweet dreams, fresh from our oven.')).toBe(true);
  const pottery='Write 3 hooks for a fictional pottery studio. Include the words “our studio” in each.';
  expect(conversationWork(pottery,[]).general).toBe(true);
  expect(translated(pottery,'Try our studio.')).toBe(true);
  expect(conversationWork(pottery+' Mention our process.',[]).general).toBe(false);
  expect(conversationWork(pottery.replace('our studio','our revenue'),[]).general).toBe(false);
  expect(translated(q,'Our revenue grew')).toBe(false);
  expect(translated(q,'Fresh from our oven [abc01234]')).toBe(false);
  expect(translated('Write from our brand guide','Our bakery.')).toBe(false);
  expect(conversationWork('Give me hooks based on our case studies',h).general).toBe(false);
 });
});
