import {it,expect} from 'vitest';import {jsonStreamResponse} from '@/lib/json-stream';
it('preserves large Unicode results across streaming byte boundaries',async()=>{const input={text:'🙂'.repeat(1500000),reports:{A:[1,2]}};const response=jsonStreamResponse(input);expect(response.headers.get('Content-Type')).toBe('application/json');expect(await response.json()).toEqual(input);});
