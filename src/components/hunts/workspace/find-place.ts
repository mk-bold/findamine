export type FoundPlace = { ok: true; lat: number; lng: number; address: string } | { ok: false; error: string };

/** Looks a place up with Google's geocoder. The Maps script must have loaded. */
export async function findPlace(query: string, near?: google.maps.LatLngBounds | null): Promise<FoundPlace> {
  try {
    const { results } = await new google.maps.Geocoder().geocode({ address: query, ...(near ? { bounds: near } : {}) });
    const location = results[0]?.geometry.location;
    if (location) return { ok: true, lat: location.lat(), lng: location.lng(), address: results[0].formatted_address ?? "" };
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "ZERO_RESULTS") {
      return { ok: false, error: "Place search isn't working right now." };
    }
  }
  return { ok: false, error: `Couldn't find "${query}". Try a fuller name or an address.` };
}
