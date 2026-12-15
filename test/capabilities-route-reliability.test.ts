import {afterEach,expect,it,vi}from 'vitest';
const m=vi.hoisted(()=>({context:vi.fn(),connectors:vi.fn()}));
vi.mock('@/lib/auth/context',()=>({resolveContext:m.context,AuthError:class extends Error{status=403}}));
vi.mock('@/lib/auth/manifest-connectors',()=>({grantedManifestConnectors:m.connectors}));
import {GET}from '@/app/api/v1/capabilities/route';
afterEach(()=>vi.resetAllMocks());
it('reauthenticates every manifest and never reads grants for a revoked key',async()=>{
 m.context.mockResolvedValueOnce({orgId:'o',key:{id:'k',capabilities:['chat'],source_types:['document'],data_source_ids:[],collection_ids:[]}}).mockRejectedValueOnce(Object.assign(Error('revoked'),{status:403}));
 m.connectors.mockResolvedValue([]);
 expect((await GET(new Request('https://brain.test/api/v1/capabilities'))).status).toBe(200);
 expect((await GET(new Request('https://brain.test/api/v1/capabilities'))).status).toBe(403);
 expect(m.context).toHaveBeenCalledTimes(2);expect(m.connectors).toHaveBeenCalledTimes(1);
 expect(m.connectors.mock.calls[0].slice(0,2)).toEqual(['o','k']);
});
