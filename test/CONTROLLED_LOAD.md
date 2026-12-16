# Controlled conversation concurrency test

Run from the backend checkout in PowerShell:

    $env:CONTROLLED_LOAD_REPORT = Join-Path $env:TEMP ('practiscale-load-' + [guid]::NewGuid().ToString() + '.json')
    npx vitest run test/controlled-conversation-load.test.ts --silent
    Get-Content $env:CONTROLLED_LOAD_REPORT -Raw

Use a fresh output path for every run. The reporter refuses overwriting prior evidence.
Without this variable, the JSON is saved under the OS temporary directory.

The test executes the actual production POST /api/v1/chat route and real signed
selection-reference, SSE, citation, word-limit, follow-up and verification-gate
code. External authentication/storage/selection/provider I/O is isolated with
synthetic dependencies and fixed delays. A network guard rejects every fetch.
It compares100 sequential conversations with100 concurrent conversations; each
conversation has an initial answer and a same-calls follow-up. The logical source
corpus has1000 synthetic call records per tenant, with105220 source characters
from10 selected calls per turn. It inserts a newer source candidate between turns
and checks that the signed cohort stays fixed. It also rejects a cross-tenant
selection token.

The synthetic verifier checks source marker and citation ownership. This tests
cross-request isolation and application verification flow; it does not establish
real-model semantic quality. Latencies and throughput are local controlled-route
measurements, not live production capacity, provider quotas or100x infrastructure
certification. Source/auth/provider dependencies and distributed rate limiting
are not load-tested. No real credentials, company data, provider calls or GHL
access are used.
