import { useEffect, useRef, useState } from "react";
import type { Map as MapInstance, Marker as MarkerInstance } from "maplibre-gl";

export type MapCoordinates = { latitude: number; longitude: number };
export const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export function MapLibreMap({ value, onChange, draggableMarker = false, ariaLabel = "Interactive map" }: { value: MapCoordinates; onChange?: (value: MapCoordinates) => void; draggableMarker?: boolean; ariaLabel?: string }) {
  const elementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapInstance | null>(null);
  const markerRef = useRef<MarkerInstance | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const onChangeRef = useRef(onChange);
  const [error, setError] = useState(false);
  onChangeRef.current = onChange;
  useEffect(() => {
    let active = true;
    void import("maplibre-gl").then(({ default: L }) => {
      if (!active || !elementRef.current || mapRef.current) return;
      const map = new L.Map({ container: elementRef.current, style: OPENFREEMAP_STYLE_URL, center: [value.longitude, value.latitude], zoom: 16, attributionControl: { compact: false } });
      const marker = new L.Marker({ color: "#B75D3C", draggable: draggableMarker }).setLngLat([value.longitude, value.latitude]).addTo(map);
      if (draggableMarker) marker.on("dragend", () => { const point = marker.getLngLat(); onChangeRef.current?.({ latitude: Number(point.lat.toFixed(6)), longitude: Number(point.lng.toFixed(6)) }); });
      map.on("click", (event) => onChangeRef.current?.({ latitude: Number(event.lngLat.lat.toFixed(6)), longitude: Number(event.lngLat.lng.toFixed(6)) }));
      map.on("error", () => setError(true));
      mapRef.current = map; markerRef.current = marker;
      const resize = () => map.resize();
      map.once("load", resize);
      if (typeof ResizeObserver !== "undefined") { resizeObserverRef.current = new ResizeObserver(resize); resizeObserverRef.current.observe(elementRef.current); }
    });
    return () => { active = false; resizeObserverRef.current?.disconnect(); resizeObserverRef.current = null; markerRef.current?.remove(); markerRef.current = null; mapRef.current?.remove(); mapRef.current = null; };
  }, [draggableMarker]);
  useEffect(() => { const map = mapRef.current; const marker = markerRef.current; if (!map || !marker) return; marker.setLngLat([value.longitude, value.latitude]); map.easeTo({ center: [value.longitude, value.latitude], duration: 250 }); setTimeout(() => map.resize(), 0); }, [value.latitude, value.longitude]);
  return <div ref={elementRef} className="public-location-map__canvas" aria-label={ariaLabel}>{error && <div className="public-location-map__missing-key" role="alert">The map could not be loaded. Please try again later.</div>}</div>;
}
