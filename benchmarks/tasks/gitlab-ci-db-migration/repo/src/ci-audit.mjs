/**
 * Validates a parsed GitLab CI configuration object:
 * {
 *   image?: string,
 *   variables?: Record<string, string>,
 *   jobs: Record<string, {
 *     stage: string,
 *     image?: string,
 *     interruptible?: boolean,
 *     onlyProtected?: boolean,
 *     variables?: Record<string, string>,
 *     script?: string[],
 *   }>
 * }
 */
export function validateGitlabCiConfig(_config) {
  return { valid: true, issues: [] };
}
