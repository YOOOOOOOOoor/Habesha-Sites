import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MapLibreMap, type MapCoordinates } from "@/features/websites/MapLibreMap";

export type PublicLocation = MapCoordinates;

export function PublicLocationMap({ location, label, previewWindow }: { location: PublicLocation; label: string; previewWindow?: Window }) {
  const [expanded, setExpanded] = useState(false);
  const targetDocument = previewWindow?.document ?? (typeof document === "undefined" ? undefined : document);
  const close = () => setExpanded(false);
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    targetDocument?.addEventListener("keydown", onKeyDown);
    return () => targetDocument?.removeEventListener("keydown", onKeyDown);
  }, [expanded, targetDocument]);
  const modal = expanded && targetDocument ? createPortal(<div className="public-location-map__backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) close(); }}><div className="public-location-map__modal" role="dialog" aria-modal="true" aria-label={`Expanded map showing ${label}`}><div className="public-location-map__modal-header"><strong>{label}</strong><button type="button" onClick={close} aria-label="Close expanded map">×</button></div><div className="public-location-map__modal-canvas"><MapLibreMap value={location} ariaLabel={`Expanded map showing ${label}`} /></div></div></div>, targetDocument.body) : null;
  return <><div className="public-location-map"><MapLibreMap value={location} ariaLabel={`Map showing ${label}`} /><button className="public-location-map__expand" type="button" onClick={() => setExpanded(true)} aria-label="Expand map">↗</button></div>{modal}</>;
}
