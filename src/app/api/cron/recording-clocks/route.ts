import {timingSafeEqual} from 'node:crypto';
import {supabaseAdmin} from '@/lib/supabase';
import {syncRecordingClocks} from '@/lib/connectors/sync-recording-clocks';
import {isDemo} from '@/lib/demo/mode';

export const maxDuration=180;
export const runtime='nodejs';
export async function GET(req:Request){
  const secret=process.env.CRON_SECRET;
  const expected=Buffer.from('Bearer '+secret);
  const received=Buffer.from(req.headers.get('authorization')??'');
  if(!secret||received.length!==expected.length||!timingSafeEqual(received,expected))return Response.json({error:'Unauthorized'},{status:401});
  if(isDemo())return Response.json({demo:true});
  try{
    // Periodically sweep old revisions too. Source edits can change the
    // document fingerprint without moving Scoring's checked_at watermark.
    const now=new Date();
    const full=now.getUTCMinutes()<10&&now.getUTCHours()%6===0;
    const stats=await syncRecordingClocks(supabaseAdmin(),{
      signal:AbortSignal.any([req.signal,AbortSignal.timeout(155000)]),
      checkedSince:full?undefined:new Date(now.getTime()-2*3600_000).toISOString()
    });
    if(!stats.sources)throw Error('No active Scoring source');
    return Response.json({ok:true,full,...stats});
  }catch{
    return Response.json({error:'Recording clock sync incomplete. The next sweep will retry.'},{status:503});
  }
}
