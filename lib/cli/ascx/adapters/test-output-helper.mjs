function pushUniqueLine(lines, nextLine) {
  const normalizedLine = String(nextLine || '').trimEnd();
  if (normalizedLine && !lines.includes(normalizedLine)) {
    lines.push(normalizedLine);
  }
}

/**
 * Compresses structured test runner output while keeping failure traces intact.
 * @param {Object} input
 * @param {string} [input.stdout] Standard output text.
 * @param {string} [input.stderr] Standard error text.
 * @param {number} input.exitCode Process exit code.
 * @param {Object} spec Runner patterns and labels.
 */
export function compressStructuredTestOutput(
  { stdout, stderr, exitCode },
  { header, filterNamePrefix, summaryPatterns, failurePatterns, fileLinePattern, assertionPattern },
) {
  const rawOutput = [stdout, stderr].filter(Boolean).join('\n');
  const lines = rawOutput.split(/\r?\n/u);
  const summaryLines = lines.filter((line) => summaryPatterns.some((re) => re.test(line.trim())));
  const failureLines = [];

  if (exitCode !== 0) {
    for (const line of lines) {
      const trimmed = line.trim();
      const matchesFailure = failurePatterns.some((re) => re.test(line) || re.test(trimmed))
        || fileLinePattern.test(line);
      if (matchesFailure) {
        pushUniqueLine(failureLines, line);
      }
    }
  }

  if (exitCode !== 0 && failureLines.length === 0 && summaryLines.length === 0) {
    return {
      filterName: `${filterNamePrefix}-raw-parse-uncertain`,
      confident: false,
      truncated: false,
      output: rawOutput,
      preservedFields: {},
    };
  }

  const outputLines = [header];
  if (summaryLines.length > 0) {
    outputLines.push(...summaryLines);
  }

  if (exitCode === 0 && failureLines.length === 0) {
    if (summaryLines.length === 0) {
      outputLines.push('result: passed');
    }
    return {
      filterName: `${filterNamePrefix}-summary`,
      confident: true,
      truncated: false,
      output: outputLines.join('\n'),
      preservedFields: { exitCode: true },
    };
  }

  if (failureLines.length > 0) {
    outputLines.push('failures:');
    outputLines.push(...failureLines.slice(0, 80));
  }

  const truncated = failureLines.length > 80;
  if (truncated) {
    outputLines.push(`... truncated ${failureLines.length - 80} more failure evidence lines`);
  }

  return {
    filterName: `${filterNamePrefix}-summary`,
    confident: true,
    truncated,
    output: outputLines.join('\n'),
    preservedFields: {
      rootError: failureLines.length > 0,
      filePath: failureLines.some((line) => fileLinePattern.test(line)),
      assertionMessage: assertionPattern
        ? failureLines.some((line) => assertionPattern.test(line))
        : false,
    },
  };
}
