export const ROUTE_POLICY_VERSION = 1;

/**
 * Local is the fail-closed default. Cloud is allowed only with explicit
 * per-note consent, an available adapter, and redaction enabled.
 */
export function decideRoute({
  requestedMode = 'local',
  consent = false,
  redactCloud = true,
  cloudState = { configured: false, adapter: 'unavailable', network: false },
  signal,
} = {}) {
  if (signal?.aborted) {
    return { route: 'local', adapter: 'cancelled', network: false, reason: 'Run cancelled before routing.' };
  }

  if (requestedMode !== 'cloud') {
    return {
      route: 'local',
      adapter: null,
      network: false,
      reason: 'Local mode selected. No network adapter is invoked.',
    };
  }

  if (consent !== true) {
    return {
      route: 'local',
      adapter: null,
      network: false,
      reason: 'Cloud consent is missing. The note stayed on this device.',
    };
  }

  if (redactCloud !== true) {
    return {
      route: 'local',
      adapter: null,
      network: false,
      reason: 'Cloud routing requires redaction. The note stayed on this device.',
    };
  }

  if (!cloudState?.configured || cloudState.adapter === 'unavailable') {
    return {
      route: 'local',
      adapter: null,
      network: false,
      reason: 'No cloud adapter is configured. The note stayed on this device.',
    };
  }

  return {
    route: 'cloud',
    adapter: cloudState.adapter,
    network: cloudState.network === true,
    reason: cloudState.network
      ? 'Explicit consent received. Redacted text will use Firebase AI Logic.'
      : 'Explicit consent received. Cloud demo is simulated locally; no request is sent.',
  };
}
