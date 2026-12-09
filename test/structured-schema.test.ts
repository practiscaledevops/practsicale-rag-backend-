
import {it,expect,vi,beforeEach} from 'vitest';
import {z} from 'zod';
const m=vi.hoisted(()=>({object:vi.fn(),text:vi.fn()}));
vi.mock('ai',async orig=>({...await orig<typeof import('ai')>(),generateObject:m.object,generateText:m.text}));
vi.mock('@/lib/llm',()=>({getModel:async()=>({modelId:'gpt-6-luna'})}));
vi.mock('@/lib/demo/mode',()=>({isDemo:()=>false}));
import {structured,hasStrictRequiredFields} from '@/lib/structured';
beforeEach(()=>vi.clearAllMocks());
it('avoids a guaranteed provider HTTP 400 for optional/default fields, supplies the real schema, and retains Zod defaults',async()=>{
 const schema=z.object({mode:z.string(),entities:z.array(z.string()).default([])});
 m.text.mockResolvedValue({text:'{"mode":"analysis"}'});
 expect(await structured({schema,prompt:'Analyze',system:'Classify'})).toMatchObject({object:{mode:'analysis',entities:[]},via:'json'});
 expect(m.object).not.toHaveBeenCalled();expect(m.text.mock.calls[0][0].system).toContain('"entities"');
});
it('keeps native structured output for compatible required-field schemas',async()=>{m.object.mockResolvedValue({object:{supported:true}});expect(await structured({schema:z.object({supported:z.boolean()}),prompt:'Verify',system:'Check'})).toMatchObject({via:'native'});expect(m.text).not.toHaveBeenCalled();});
it('rejects malformed JSON rather than treating a failed classifier as evidence',async()=>{m.text.mockResolvedValue({text:'{"mode":17}'});expect(await structured({schema:z.object({mode:z.string().default('general')}),prompt:'Classify',system:'Check'})).toBeNull();});
it('detects optional fields in nested objects, not only the top level',()=>expect(hasStrictRequiredFields({type:'object',required:['nested'],properties:{nested:{type:'object',properties:{unknown:{type:'string'}}}}})).toBe(false));
