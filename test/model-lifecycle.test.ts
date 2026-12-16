import {describe,it,expect,vi} from 'vitest';
import {assertModelNotRetired,ModelRetiredError,retiredModelReason,catalogAvailability} from '@/lib/model-lifecycle';
import {getCatalog} from '@/lib/models-catalog';
describe('observed retired model lifecycle',()=>{
 it('keeps GPT-5 identifier but cannot enable it with a configured provider key',()=>{vi.stubEnv('OPENAI_API_KEY','configured-test-not-a-secret');const model=getCatalog().find(m=>m.id==='gpt-5');expect(model).toMatchObject({id:'gpt-5',availability:{status:'unavailable'}});expect(model?.availability.reason).toContain('Choose an enabled model');expect(catalogAvailability('gpt-5',true).status).toBe('unavailable');vi.unstubAllEnvs();});
 it('rejects retired concrete selections without remapping historical identifiers',()=>{expect(()=>assertModelNotRetired('gpt-5')).toThrow(ModelRetiredError);expect(retiredModelReason(' GPT-5 ')).toContain('deprecated');expect(()=>assertModelNotRetired('gpt-6.1-sol')).not.toThrow();expect(retiredModelReason('gpt-5-future')).toBeUndefined();});
 it('does not confuse absent provider configuration with observed retirement',()=>{expect(catalogAvailability('gpt-4o',false)).toEqual({status:'unavailable',reason:'no api key'});expect(catalogAvailability('gpt-4o',true)).toEqual({status:'available'});});
});
