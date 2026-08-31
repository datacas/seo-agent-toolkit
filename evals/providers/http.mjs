/**
 * Generic JSON-over-HTTP provider. Configured entirely by environment so this
 * repository does not name or depend on any specific vendor.
 *
 *   SEO_EVAL_URL        required. Full endpoint URL.
 *   SEO_EVAL_MODEL      required. Model identifier, sent as `model`.
 *   SEO_EVAL_KEY        optional. Sent as `Authorization: Bearer <key>` unless
 *                       SEO_EVAL_AUTH_HEADER names a different header.
 *   SEO_EVAL_AUTH_HEADER optional. Header name for the key.
 *   SEO_EVAL_RESPONSE_PATH optional. Dot path to the text in the JSON response.
 *                       Default: choices.0.message.content
 *   SEO_EVAL_MAX_TOKENS optional. Defaults to 2000.
 */
const env = (name, fallback) => process.env[name] ?? fallback;

function pick(value, path) {
  return path.split('.').reduce((current, key) => (current == null ? current : current[key]), value);
}

export default async function complete({ system, prompt, signal }) {
  const url = env('SEO_EVAL_URL');
  const model = env('SEO_EVAL_MODEL');
  if (!url || !model) throw new Error('SEO_EVAL_URL and SEO_EVAL_MODEL are required for the http provider');

  const headers = { 'content-type': 'application/json' };
  const key = env('SEO_EVAL_KEY');
  if (key) headers[env('SEO_EVAL_AUTH_HEADER', 'authorization')] = env('SEO_EVAL_AUTH_HEADER') ? key : `Bearer ${key}`;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model,
      max_tokens: Number(env('SEO_EVAL_MAX_TOKENS', '2000')),
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
    })
  });
  if (!response.ok) throw new Error(`Provider returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const text = pick(await response.json(), env('SEO_EVAL_RESPONSE_PATH', 'choices.0.message.content'));
  if (typeof text !== 'string') throw new Error('Could not read text from the response; set SEO_EVAL_RESPONSE_PATH');
  return text;
}
