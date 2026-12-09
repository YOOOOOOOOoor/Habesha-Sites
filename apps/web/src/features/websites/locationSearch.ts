export interface NominatimResult {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  type?: string;
  category?: string;
}
const resultCache = new Map<string, NominatimResult[]>();

export function normalizeLocationQuery(value: string): string {
  return value.replace(/[;,|]+/gu, ",").replace(/\s+/gu, " ").replace(/\s*,\s*/gu, ", ").trim();
}

export function buildLocationSearchQueries(value: string): string[] {
  const normalized = normalizeLocationQuery(value);
  if (!normalized) return [];
  const parts = normalized.split(",").map((part) => part.trim()).filter(Boolean);
  const candidates = [normalized, normalized.replace(/,\s*/gu, " ")];
  if (parts.length > 1) candidates.push(...parts, [...parts].reverse().join(", "));
  return [...new Set(candidates.map(normalizeLocationQuery).filter(Boolean))].slice(0, 5);
}

function resultKey(result: NominatimResult): string {
  if (result.place_id !== undefined) return `place:${result.place_id}`;
  if (result.osm_type && result.osm_id !== undefined) return `osm:${result.osm_type}:${result.osm_id}`;
  return `coord:${Number(result.lat).toFixed(6)},${Number(result.lon).toFixed(6)}:${result.display_name.toLowerCase().replace(/\s+/gu, " ").trim()}`;
}

export function rankLocationResults(results: NominatimResult[], originalQuery: string): NominatimResult[] {
  const terms = normalizeLocationQuery(originalQuery).toLowerCase().split(/[\s,]+/u).filter((term) => term.length > 1);
  const unique = new Map<string, NominatimResult>();
  for (const result of results) unique.set(resultKey(result), result);
  return [...unique.values()].sort((a, b) => score(b) - score(a));
  function score(result: NominatimResult): number {
    const text = `${result.name ?? ""} ${result.display_name} ${result.type ?? ""} ${result.category ?? ""}`.toLowerCase();
    const matched = terms.filter((term) => text.includes(term)).length;
    const exact = text.includes(normalizeLocationQuery(originalQuery).toLowerCase()) ? 20 : 0;
    return matched * 10 + exact;
  }
}

export async function searchLocation(query: string, fetcher: typeof fetch = fetch): Promise<NominatimResult[]> {
  const queries = buildLocationSearchQueries(query);
  const first = queries[0];
  if (!first) return [];
  const request = async (candidate: string) => {
    const key = candidate.toLowerCase();
    const cached = resultCache.get(key); if (cached) return cached;
    const response = await fetcher(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(candidate)}`, { headers: { Accept: "application/json", "Accept-Language": "en" } });
    if (response.status === 429) throw new Error("The location search service is busy. Please wait a moment and try again.");
    if (!response.ok) throw new Error("Location search is temporarily unavailable.");
    const results = await response.json() as NominatimResult[];
    resultCache.set(key, results); return results;
  };
  const primary = await request(first);
  if (primary.length) return rankLocationResults(primary, query);
  const fallbackResults: NominatimResult[] = [];
  for (const candidate of queries.slice(1)) {
    const batch = await request(candidate);
    fallbackResults.push(...batch);
    if (batch.length) break;
  }
  return rankLocationResults(fallbackResults, query);
}
