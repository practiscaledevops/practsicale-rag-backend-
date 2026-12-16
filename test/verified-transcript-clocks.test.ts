import {it,expect} from 'vitest';
import {clockForDocument} from '@/lib/connectors/sync-recording-clocks';
import {validRecordingForSource} from '@/lib/connectors/recording-clock-cache';
const record='d78d37e4-9a96-482c-8783-eabf663817f2',updated='2025-01-10T04:30:38.231145Z';
const row={document_id:'tx',metadata:{source_record_id:record,source_updated_at:updated,call_date_basis:'source',call_date:'2025-01-09',recording_links:[]}};
const fact={report_id:record,recording_url:'https://fathom.video/calls/1345',recording_id:'1345',status:'verified',started_at:'2025-01-09T21:31:08.001+00:00',checked_at:'2025-01-11T04:31:00Z',source_updated_at:updated};
it('allows exact authenticated private pointers with no conflicting link or date',()=>{
 expect(clockForDocument(row,fact)?.recording_url).toBe(fact.recording_url);
 for(const patch of [{recording_id:'3'},{started_at:'2025-01-05T21:31:08Z'},{recording_url:fact.recording_url+'?token=bad'}])expect(clockForDocument(row,{...fact,...patch})).toBeNull();
 expect(clockForDocument({...row,metadata:{...row.metadata,recording_links:['https://fathom.video/share/other']}},fact)).toBeNull();
 expect(validRecordingForSource(row,{url:fact.recording_url,recordingId:'1345',startedAt:fact.started_at})).toBe(false);
});
it('resolves a concatenated field only from a verified member of the field',()=>{
 const a='https://fathom.video/share/a',b='https://fathom.video/share/b';
 const doc={...row,metadata:{...row.metadata,recording_links:[a+'\n\n'+b]}};
 expect(clockForDocument(doc,{...fact,recording_url:b})).not.toBeNull();
 expect(clockForDocument(doc,{...fact,recording_url:b+'x'})).toBeNull();
});
