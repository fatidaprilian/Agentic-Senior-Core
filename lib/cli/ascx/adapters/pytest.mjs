import { compressStructuredTestOutput } from './test-output-helper.mjs';

const SUMMARY_PATTERNS = [
  /^=+.*(?:passed|failed|error|skipped|warnings?).*=+$/iu,
  /^\d+\s+(?:passed|failed|error|skipped)/iu,
];

const FAILURE_PATTERNS = [
  /^FAILED\s+/u,
  /^ERROR\s+/u,
  /^E\s+/u,
  /^_{3,}.*_{3,}$/u,
  /^=+\s+short test summary info\s+=+$/iu,
];

const FILE_LINE_PATTERN = /(?:[A-Za-z]:)?[^\s:]+\.py:\d+/u;
const ASSERTION_PATTERN = /AssertionError|^E\s+assert\b/iu;

/**
 * Compresses pytest output into summary + failure evidence lines.
 */
export function compressPytestOutput(payload) {
  return compressStructuredTestOutput(payload, {
    header: 'pytest summary:',
    filterNamePrefix: 'pytest',
    summaryPatterns: SUMMARY_PATTERNS,
    failurePatterns: FAILURE_PATTERNS,
    fileLinePattern: FILE_LINE_PATTERN,
    assertionPattern: ASSERTION_PATTERN,
  });
}
