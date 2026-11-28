import { compressStructuredTestOutput } from './test-output-helper.mjs';

const SUMMARY_PATTERNS = [
  /^running \d+ tests?$/u,
  /^Doc-tests\s+/u,
  /^test result:\s+(?:ok|FAILED)\./u,
];

const FAILURE_PATTERNS = [
  /^test\s+.*\.\.\.\s+FAILED$/u,
  /^----\s+.*\s+stdout\s+----$/u,
  /panicked at\b/u,
  /^error(?:\[E\d+\])?:/u,
  /[^\s:]+\.rs:\d+:\d+/u,
  /^failures:$/u,
  /assertion .* failed/iu,
];

const FILE_LINE_PATTERN = /[^\s:]+\.rs:\d+:\d+/u;
const ASSERTION_PATTERN = /panicked at|assertion .* failed/iu;

/**
 * Compresses `cargo test` output into summary + panic/failure evidence.
 */
export function compressCargoTestOutput(payload) {
  return compressStructuredTestOutput(payload, {
    header: 'cargo test summary:',
    filterNamePrefix: 'cargo-test',
    summaryPatterns: SUMMARY_PATTERNS,
    failurePatterns: FAILURE_PATTERNS,
    fileLinePattern: FILE_LINE_PATTERN,
    assertionPattern: ASSERTION_PATTERN,
  });
}
