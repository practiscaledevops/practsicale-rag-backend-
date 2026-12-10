import type {RecordingSelectionStats} from './scoring-call-time';
export function verifiedIndexCoverage(stats:RecordingSelectionStats|undefined):string|null{
 if(stats?.policy!=='current_verified_index')return null;
 return 'Selection policy: latest CURRENT source-matching verified recording-time index. '+stats.indexedClockRecords+' of '+stats.totalSourceRecords+' source records have eligible verified clocks; '+stats.unknownTimesExcluded+' unverified or undated records are excluded, including '+stats.unindexedAtOrAfterCutoff+' that could fall at or after the selected cutoff. This is NOT an exact global latest ranking. Source roster checked '+stats.sourceMetadataCheckedAt+'.'+(stats.clockEvidenceCheckedFrom&&stats.clockEvidenceCheckedThrough?' Recording-clock evidence checked '+stats.clockEvidenceCheckedFrom+' through '+stats.clockEvidenceCheckedThrough+'.':'');
}
