import {describe,it,expect}from 'vitest';
import {wantsActivityTeamReport,renderActivityTeamReport,type ActivityTeamSourceRow}from '@/lib/connectors/activity-team-report';
const source=(report:string,data:unknown):ActivityTeamSourceRow=>({report,available:true,result:{from:'2026-12-01',through:'2026-12-10',fetched_at:'2026-12-10T13:36:51Z',data}});
const perf=source('performance',{summary:{closings:25,usd_minor:2510000},teams:[{label:'Team Fahad',closings:11,usd_minor:775000},{label:'Team Mike',closings:8,usd_minor:620000}]});
describe('typed activity/team report',()=>{
 it('matches rough report wording and excludes actual coaching or writing',()=>{
  expect(wantsActivityTeamReport('and how many dials this month and which team perform best?')).toBe(true);
  expect(wantsActivityTeamReport('setter dials which best team')).toBe(true);
  for(const q of ['Coach setters using dials and team results','Write team script about dials','Why did team dials fall?'])expect(wantsActivityTeamReport(q)).toBe(false);
 });
 it('keeps generic CRM totals separate from team source results',()=>{
  const answer=renderActivityTeamReport('dials and best team',[source('activity',{totals:{dials:61673,connected_calls:42799},source_user_count:131}),perf]);
  expect(answer).toContain('61,673 all-CRM-user dials');expect(answer).toContain('not setter-only');
  expect(answer).toContain('Team Fahad (11)');expect(answer).toContain('company summary is 25 / $25,100.00');
  expect(answer).not.toContain('individual setters');
 });
 it('preserves setter-only identity totals and current team grouping with no client details',()=>{
  const answer=renderActivityTeamReport('setter dials and which team performs best',[source('activity',{setter_activity_available:true,setter_dials:59092,verified_mapped_setter_dials:59092,verified_mapped_setter_connected_calls:41032,classified_setters:122,mapped_setters:122,unmapped_setters:0,current_team_activity:[{team:'Team Fahad',dials:15567,connected_calls:10618,setters:33},{team:'Team Mike',dials:11586,connected_calls:8870,setters:31}]}),perf]);
  expect(answer).toContain('59,092 setter dials');expect(answer).toContain('41,032 connected');expect(answer).toContain('122 of 122');
  expect(answer).toContain('| Team Fahad | 15,567 | 10,618 |');expect(answer).toContain('current');expect(answer).not.toContain('not teams');
  expect(answer.split(/\s+/).length).toBeLessThan(400);
 });
 it('never relabels mapped subtotal as complete and preserves winner ties',()=>{
  const answer=renderActivityTeamReport('setter dials best team',[source('activity',{setter_activity_available:false,setter_dials:null,verified_mapped_setter_dials:20,verified_mapped_setter_connected_calls:10,classified_setters:3,mapped_setters:2,unmapped_setters:1}),source('performance',{summary:{closings:4,usd_minor:200},teams:[{label:'Team A',closings:2,usd_minor:100},{label:'Team B',closings:2,usd_minor:100}]})]);
  expect(answer).toContain('subtotal only');expect(answer).toContain('1 setters are unlinked');expect(answer).toContain('Team A, Team B (2)');expect(answer).toContain('no individual ranking');
 });
 it('reports precise missing source rather than retracting earlier facts or inventing zero',()=>{
  const answer=renderActivityTeamReport('setter dials best team',[{report:'activity',available:false},perf]);
  expect(answer).toContain('unavailable');expect(answer).toContain('not zero');expect(answer).toContain('does not invalidate');
 });
 it('does not join team performance from a different period or accept malformed activity counts',()=>{
  const other={...perf,result:{...perf.result!,through:'2026-12-09'}};
  const answer=renderActivityTeamReport('dials best team',[source('activity',{totals:{dials:-1,connected_calls:4}}),other]);
  expect(answer).not.toContain('**-1');expect(answer).toContain('unavailable');
 });
});


it('keeps signed source financial adjustments without rejecting the performance domain',()=>{
 const answer=renderActivityTeamReport('dials best team',[source('activity',{totals:{dials:10,connected_calls:3}}),source('performance',{summary:{closings:1,usd_minor:-500},teams:[{label:'Team Mike',closings:1,usd_minor:-500}]})]);
 expect(answer).toContain('Team Mike');expect(answer).toContain('$-5.00');expect(answer).not.toContain('team performance is unavailable');
});
it('displays attribution buckets but excludes them from named-team winners',()=>{
 const answer=renderActivityTeamReport('dials best team',[source('activity',{totals:{dials:10,connected_calls:3}}),source('performance',{summary:{closings:31,usd_minor:3100},teams:[{label:'No team',closings:10,usd_minor:1000},{label:'Not attributed',closings:10,usd_minor:1000},{label:'No setter named',closings:10,usd_minor:1000},{label:'Team Fahad',closings:1,usd_minor:100}]})]);
 expect(answer).toContain('| No team | 10 |');expect(answer).toContain('by closings: Team Fahad (1)');expect(answer).toContain('by sales value: Team Fahad ($1.00)');
});
