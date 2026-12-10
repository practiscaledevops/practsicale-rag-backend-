import type {RecordingSelectionStats} from './scoring-call-time';
export function verifiedIndexCoverage(stats:RecordingSelectionStats|undefined):string|null{
 if(stats?.policy!=='current_verified_index')return null;
 return 'Latest calls among currently verified recording times: '+stats.indexedClockRecords+' of '+stats.totalSourceRecords+' records have verified clocks. '+stats.unknownTimesExcluded+' unverified records excluded; '+stats.unindexedAtOrAfterCutoff+' could fall at or after the cutoff, so newer unverified calls may exist.'+(stats.undatedRecordsRanked?' '+stats.undatedRecordsRanked+' calls have no calendar date in Scoring; their verified Fathom recording start supplies the displayed call date and time.':'')+' Source records checked '+stats.sourceMetadataCheckedAt+'.'+(stats.clockEvidenceCheckedFrom&&stats.clockEvidenceCheckedThrough?' Recording times verified between '+stats.clockEvidenceCheckedFrom+' and '+stats.clockEvidenceCheckedThrough+'.':'');
}
