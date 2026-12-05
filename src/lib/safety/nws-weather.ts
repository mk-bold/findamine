/**
 * National Weather Service (api.weather.gov) active-alert lookup for the
 * pre-hunt safety briefing.
 *
 * Strictly warn-only and fail-open: weather lookups must never block play if
 * the external API is slow, unreachable, rate-limited, or returns non-US/error
 * responses. No API key required (NWS requests a descriptive User-Agent).
 */

const NWS_ALERTS_ORIGIN = "https://api.weather.gov/alerts/active";
const NWS_USER_AGENT = "Findamine/1.0 (support@findamine.app)";
const DEFAULT_TIMEOUT_MS = 2500;
const MAX_ALERTS = 3;

const REPORTABLE_SEVERITIES = new Set(["Extreme", "Severe", "Moderate"]);

export interface FetchNwsWeatherOptions {
  /** Override `fetch` (and bypass the test-env network skip) for unit tests. */
  fetcher?: typeof fetch;
  /** Request timeout in milliseconds (defaults to 2500 ms). */
  timeoutMs?: number;
}

interface NwsFeature {
  properties?: {
    event?: unknown;
    severity?: unknown;
    status?: unknown;
    messageType?: unknown;
  };
}

interface NwsAlertsResponse {
  features?: unknown;
}

/**
 * Fetches deduplicated active NWS alert event titles (at most 3) for the
 * given coordinates. Only reports Extreme, Severe, and Moderate actual alerts.
 * Returns `[]` on invalid coordinates, test-mode without a custom fetcher, or
 * any network/parse error.
 */
export async function fetchNwsWeatherAlerts(
  latitude: number,
  longitude: number,
  options: FetchNwsWeatherOptions = {}
): Promise<string[]> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return [];
  }

  if (!options.fetcher && process.env.NODE_ENV === "test") {
    return [];
  }

  const doFetch = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const point = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

  try {
    const response = await doFetch(`${NWS_ALERTS_ORIGIN}?point=${encodeURIComponent(point)}`, {
      method: "GET",
      headers: {
        Accept: "application/geo+json",
        "User-Agent": NWS_USER_AGENT,
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    if (!response.ok) return [];

    const payload = (await response.json()) as NwsAlertsResponse;
    if (!Array.isArray(payload?.features)) return [];

    const events: string[] = [];
    const seen = new Set<string>();

    for (const raw of payload.features as NwsFeature[]) {
      const props = raw?.properties;
      if (!props) continue;
      if (props.status === "Test" || props.messageType === "Cancel") continue;
      if (typeof props.severity !== "string" || !REPORTABLE_SEVERITIES.has(props.severity)) {
        continue;
      }
      if (typeof props.event !== "string") continue;
      const event = props.event.trim();
      if (!event || seen.has(event)) continue;
      seen.add(event);
      events.push(event);
      if (events.length >= MAX_ALERTS) break;
    }

    return events;
  } catch {
    return [];
  }
}
