import {it,expect} from 'vitest';import {transientModelError} from '@/lib/transient-model-error';
it('recognizes transient provider failures without treating budget, rate limit or cancellation as retryable',()=>{for(const e of [{statusCode:500},{type:'server_error'},{responseBody:JSON.stringify({error:{type:'overloaded_error'}})}])expect(transientModelError(e)).toBe(true);for(const e of [{statusCode:429},{code:'insufficient_quota'},new Error('Request model budget reached'),new DOMException('abort','AbortError'),{statusCode:401},null])expect(transientModelError(e)).toBe(false);});

it('recovers the observed provider overload shape without retrying quota or cancellation',()=>{
 expect(transientModelError({type:'service_unavailable_error',code:'server_is_overloaded'})).toBe(true);
 expect(transientModelError({statusCode:429,type:'service_unavailable_error',code:'server_is_overloaded'})).toBe(false);
 expect(transientModelError({statusCode:503,code:'insufficient_quota'})).toBe(false);
});
