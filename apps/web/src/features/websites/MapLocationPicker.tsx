import { useState, type FormEvent } from "react";
import { MapLibreMap, type MapCoordinates } from "./MapLibreMap";
import { searchLocation, type NominatimResult } from "./locationSearch";
import { failureKind, failureMessage, notify } from "@/lib/notify";

const ADDIS_ABABA: MapCoordinates = { latitude: 9.03, longitude: 38.74 };

export function MapLocationPicker({ value, onChange }: { value?: MapCoordinates; onChange: (location: (MapCoordinates & { address?: string }) | undefined) => void }) {
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const mapValue = value ?? ADDIS_ABABA;
  async function findLocation(event: FormEvent) {
    event.preventDefault(); const query = search.trim(); if (!query || searching) return;
    setSearching(true); setError("");
    try {
      const found = await searchLocation(query); setResults(found);
      if (!found.length) setError("No matching places found.");
    } catch (cause) {
      setResults([]);
      // The search service's own errors (busy, unavailable) are plain Errors with a readable message.
      notify.error(failureKind(cause) === "unknown" && cause instanceof Error ? cause.message : failureMessage(cause, "Location search is temporarily unavailable. You can still click the map to select a point."));
    }
    finally { setSearching(false); }
  }
  const selectResult = (result: NominatimResult) => { const location = { latitude: Number(Number(result.lat).toFixed(6)), longitude: Number(Number(result.lon).toFixed(6)), address: result.display_name.trim().slice(0, 300) }; onChange(location); setSearch(result.display_name); setResults([]); setError(""); };
  return <div className="space-y-3"><form className="flex flex-col gap-2 sm:flex-row" onSubmit={findLocation}><input className="editor-field-control min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 py-2.5 text-sm" value={search} onChange={(event) => { setSearch(event.target.value); setError(""); }} placeholder="Search a business or address" aria-label="Search map location" /><button className="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted" disabled={searching} type="submit">{searching ? "Searching…" : "Search"}</button></form>{results.length > 0 && <div className="space-y-1 rounded-lg border border-border p-2" role="listbox" aria-label="Location search results">{results.map((result, index) => <button className="block w-full rounded-md p-2 text-left text-sm hover:bg-muted" key={`${result.place_id ?? `${result.lat}-${result.lon}`}-${index}`} type="button" role="option" onClick={() => selectResult(result)}><span className="block font-medium">{result.name || result.display_name.split(",")[0]}</span><span className="block text-xs text-muted-foreground">{result.display_name}</span></button>)}</div>}<p className="text-xs leading-5 text-muted-foreground">Search for your business or click the map to select its exact location. Drag the marker to adjust it.</p><div className="relative"><div className="h-72 w-full overflow-hidden rounded-xl border border-border bg-muted"><MapLibreMap value={mapValue} draggableMarker={Boolean(value)} onChange={(location) => onChange(location)} ariaLabel="Interactive map picker" /></div></div>{value ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3 text-xs"><span>Selected location: {value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}</span><button className="font-semibold text-destructive underline" type="button" onClick={() => onChange(undefined)}>Remove location</button></div> : <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">No location selected yet.</p>}{error && <p className="text-xs text-muted-foreground" role="status">{error}</p>}</div>;
}
