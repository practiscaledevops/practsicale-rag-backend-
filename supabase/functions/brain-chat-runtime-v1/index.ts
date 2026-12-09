import postgres from 'postgres';
import {createGatewayHandler} from './handler.ts';
const database=Deno.env.get('SUPABASE_DB_URL');
const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
if(!database)throw Error('Database connection unavailable');
// One direct connection per isolate; idle connections are released promptly.
const sql=postgres(database,{max:1,prepare:false,idle_timeout:10,connect_timeout:5});
Deno.serve(createGatewayHandler(secret,async query=>sql.begin(async tx=>{
 await tx.unsafe('set local role service_role');
 await tx.unsafe("set local statement_timeout='6s'");
 const rows=await tx.unsafe(query.sql,query.values as never[]);
 return rows[0]?.value??null;
})));
