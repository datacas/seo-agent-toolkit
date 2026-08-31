/**
 * Release guards. Pure and side-effect free so they can be tested directly,
 * rather than by depending on whatever this repository's own metadata happens
 * to say today.
 */

/** Placeholder tokens a scaffold leaves behind and a publish must never carry. */
const PLACEHOLDER = /\b(OWNER|YOUR[-_]?ORG|YOUR[-_]?NAME|USERNAME|example|changeme|TODO)\b/iu;

/**
 * True when a repository URL is missing or still carries a scaffold placeholder.
 * A release published under one of these points users at a repository that does
 * not exist, so `--strict` refuses it.
 * @param {string | undefined | null} url
 */
export function isPlaceholderRepository(url) {
  if (typeof url !== 'string' || url.trim() === '') return true;
  return PLACEHOLDER.test(url);
}
