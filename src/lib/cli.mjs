import { readFile } from 'node:fs/promises';
import { stat } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { isAbsolute, resolve } from 'node:path';

/**
 * @param {string[]} [argv]
 * @returns {{ options: Record<string, string|true>, positional: string[] }}
 */
export function parseArgs(argv = process.argv.slice(2)) {
  /** @type {Record<string, string|true>} */
  const options = {};
  /** @type {string[]} */
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--') {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const equal = token.indexOf('=');
    const rawKey = equal === -1 ? token.slice(2) : token.slice(2, equal);
    const key = rawKey.replaceAll('-', '_');
    if (!key) throw new Error('Invalid empty option');
    if (equal !== -1) {
      options[key] = token.slice(equal + 1);
    } else if (argv[index + 1] && !argv[index + 1].startsWith('--')) {
      options[key] = argv[index + 1];
      index += 1;
    } else {
      options[key] = true;
    }
  }
  return { options, positional };
}

/**
 * @param {Record<string, unknown>} options
 * @param {string} name
 * @returns {string}
 */
export function required(options, name) {
  const value = options[name];
  if (value === undefined || value === true || value === '') throw new Error(`Missing required option --${name.replaceAll('_', '-')}`);
  return String(value);
}

function rejectRelativeTraversal(file) {
  if (!isAbsolute(file) && file.split(/[\\/]+/u).includes('..')) {
    throw new Error('Relative paths containing .. are rejected; use an explicit absolute path if required');
  }
}

/**
 * @param {string} file
 * @returns {Promise<{ text: string, source: EvidenceSource }>}
 */
export async function readExplicitFile(file) {
  rejectRelativeTraversal(file);
  const path = resolve(process.cwd(), file);
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`Input is not a regular file: ${file}`);
  return { text: await readFile(path, 'utf8'), source: { kind: 'file', path } };
}

/**
 * @param {string} raw
 * @returns {URL}
 */
export function validateTargetUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http:// and https:// URLs are allowed');
  if (parsed.username || parsed.password) throw new Error('URLs with credentials are rejected');
  const host = parsed.hostname.toLowerCase().replace(/\.$/u, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local and internal hostnames are rejected');
  }
  if (host === '0.0.0.0' || host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    throw new Error('Local or private IP targets are rejected');
  }
  const octets = host.split('.').map(Number);
  if (octets.length === 4 && octets.every(Number.isInteger) && octets.every((part) => part >= 0 && part <= 255)) {
    const [a, b] = octets;
    if (a === 10 || a === 127 || a === 169 && b === 254 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31) {
      throw new Error('Local or private IP targets are rejected');
    }
  }
  return parsed;
}

function privateAddress(address) {
  const value = address.toLowerCase().replace(/^\[|\]$/gu, '');
  if (value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:')) return true;
  const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/u);
  const ipv4 = mapped?.[1] ?? value;
  const octets = ipv4.split('.').map(Number);
  if (octets.length !== 4 || !octets.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) return false;
  const [a, b] = octets;
  return a === 10 || a === 127 || a === 0 || a === 169 && b === 254 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31;
}

async function assertPublicResolution(hostname) {
  if (/^\d+\.\d+\.\d+\.\d+$/u.test(hostname)) return;
  if (hostname.includes(':')) { if (privateAddress(hostname)) throw new Error('Target resolves to a local or private address'); return; }
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (addresses.some((entry) => privateAddress(entry.address))) throw new Error('Target resolves to a local or private address');
}

async function boundedBody(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(`Response exceeds --max-bytes ${maxBytes}`);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
}

/**
 * @typedef {{ timeoutMs?: number, maxBytes?: number, redirect?: 'manual'|'follow'|'error', readBody?: boolean }} FetchOptions
 * @param {string} rawUrl
 * @param {FetchOptions} [options]
 * @returns {Promise<{ text: string, response: Response, url: string }>}
 */
export async function fetchText(rawUrl, { timeoutMs = 10000, maxBytes = 2_000_000, redirect = 'manual', readBody = true } = {}) {
  const url = validateTargetUrl(rawUrl);
  await assertPublicResolution(url.hostname.replace(/^\[|\]$/gu, ''));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(timeoutMs));
  try {
    const response = await fetch(url, { redirect, signal: controller.signal, headers: { 'user-agent': 'seo-agent-toolkit-evidence/0.1' } });
    const text = readBody ? await boundedBody(response, Number(maxBytes)) : '';
    if (!readBody && response.body) await response.body.cancel();
    return { text, response, url: response.url || url.href };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read from an explicit `--file` or `--url`. Never guesses an input.
 * @param {Record<string, unknown>} options
 * @param {FetchOptions & { defaultUrlPath?: string|null }} [readOptions]
 * @returns {Promise<{ text: string, source: EvidenceSource }>}
 */
export async function readSource(options, { defaultUrlPath = null, ...fetchOptions } = {}) {
  if (options.file && options.url) throw new Error('Use either --file or --url, not both');
  if (options.file) return readExplicitFile(String(options.file));
  if (!options.url) throw new Error('Provide an explicit --file or --url');
  let rawUrl = String(options.url);
  if (defaultUrlPath && new URL(rawUrl).pathname === '/') rawUrl = new URL(defaultUrlPath, rawUrl).href;
  const result = await fetchText(rawUrl, fetchOptions);
  return { text: result.text, source: { kind: 'url', url: result.url, status: result.response.status } };
}

/**
 * @typedef {'measured'|'observed'|'inferred'|'estimated_qualitative'|'not_measured'|'not_available'|'not_applicable'} EvidenceState
 * @typedef {'critical'|'high'|'medium'|'low'|'info'} Severity
 * @typedef {{ kind: 'file'|'url', path?: string, url?: string, status?: number }} EvidenceSource
 * @typedef {{ id: string, state: EvidenceState, severity: Severity, [key: string]: unknown }} Finding
 * @typedef {{ tool: string, ok: boolean, sources: EvidenceSource[], findings: Finding[], [key: string]: unknown }} Evidence
 */

/** Evidence states defined by spec/evidence-contract.md. */
export const EVIDENCE_STATES = ['measured', 'observed', 'inferred', 'estimated_qualitative', 'not_measured', 'not_available', 'not_applicable'];
const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

/**
 * Normalise and print one evidence envelope.
 *
 * `ok` means the tool completed, never that the data is clean: a redirect map full
 * of loops still reports `ok: true` with findings. Conflating the two makes a data
 * problem indistinguishable from a crash.
 *
 * `sources` is always an array and `findings` is always present, so a skill can rely
 * on the same shape from every tool.
 *
 * @param {string} tool
 * @param {Record<string, unknown>} payload
 */
export function emitEvidence(tool, payload) {
  const { source, sources, findings, ok, ...rest } = payload;
  /** @param {any} value @returns {any[]} */
  const asList = (value) => (Array.isArray(value) ? value : [value]);
  /** @type {EvidenceSource[]} */
  const list = sources ? asList(sources) : source ? asList(source) : [];

  /** @type {Finding[]} */
  const normalized = asList(findings ?? []).map((finding, index) => {
    if (!finding || typeof finding.id !== 'string' || !finding.id) {
      throw new Error(`${tool}: finding ${index} has no id`);
    }
    if (!EVIDENCE_STATES.includes(finding.state)) {
      throw new Error(`${tool}: finding "${finding.id}" has invalid evidence state ${JSON.stringify(finding.state)}`);
    }
    const severity = finding.severity ?? 'info';
    if (!SEVERITIES.includes(severity)) {
      throw new Error(`${tool}: finding "${finding.id}" has invalid severity ${JSON.stringify(severity)}`);
    }
    return { ...finding, severity };
  });

  emit({ tool, ok: ok ?? true, sources: list, findings: normalized, ...rest });
}

/** @param {unknown} value */
export function emit(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * @param {string} text
 * @returns {string[][]}
 */
export function csvRows(text) {
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (char !== '\r') field += char;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((candidate) => candidate.some((value) => value.trim() !== ''));
}

/**
 * @param {string} text
 * @returns {Record<string, string>[]}
 */
export function objectsFromCsv(text) {
  const rows = csvRows(text);
  if (!rows.length) return [];
  const headers = rows[0].map((header) => header.trim().toLowerCase().replaceAll(/[^a-z0-9]+/gu, '_').replace(/^_|_$/gu, ''));
  return rows.slice(1).map((values) => Object.fromEntries(headers.map((header, index) => [header, (values[index] ?? '').trim()])));
}

/**
 * @param {string|null|undefined} raw
 * @param {string} [base]
 * @returns {string}
 */
export function normalizeUrl(raw, base = undefined) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return '';
  try { return new URL(raw, base).href; } catch { return String(raw).trim(); }
}

/**
 * @param {() => Promise<void>} main
 * @param {string} [tool]
 */
export async function runMain(main, tool = 'unknown') {
  try { await main(); }
  catch (error) {
    // Same envelope on failure, so a consumer never has to branch on shape.
    emit({ tool, ok: false, sources: [], findings: [], error: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  }
}
