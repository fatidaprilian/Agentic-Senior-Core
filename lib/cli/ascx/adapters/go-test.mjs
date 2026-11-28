import { compressStructuredTestOutput } from './test-output-helper.mjs';

const SUMMARY_PATTERNS = [
  /^(?:ok|\?|FAIL)\s+\S+/u,
];

const FAILURE_PATTERNS = [
  /^---\s+FAIL:/u,
  /^\s+[^\s:]+\.go:\d+:/u,
  /^panic:/iu,
  /^\s*Error(?:\s+Trace)?:/u,
  /^FAIL\b/u,
];

const FILE_LINE_PATTERN = /(?:[A-Za-z]:)?[^\s:]+\.go:\d+/u;
const ASSERTION_PATTERN = /panic:|Error(?:\s+Trace)?:|got\s+.*want\s+/iu;

/**
 * Compresses `go test` output into package summaries + failure diagnostics.
 */
export function compressGoTestOutput(payload) {
  return compressStructuredTestOutput(payload, {
    header: 'go test summary:',
    filterNamePrefix: 'go-test',
    summaryPatterns: SUMMARY_PATTERNS,
    failurePatterns: FAILURE_PATTERNS,
    fileLinePattern: FILE_LINE_PATTERN,
    assertionPattern: ASSERTION_PATTERN,
  });
}
