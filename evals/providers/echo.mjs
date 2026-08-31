/**
 * Offline provider. Deterministic, contacts nothing, and is expected to fail the
 * behavioural assertions — its job is to prove the harness runs end to end.
 */
export default async function complete({ prompt }) {
  return `echo-provider: no model was contacted. Received ${prompt.length} characters.`;
}
