"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleF, GoogleMap, MarkerF, PolylineF } from "@react-google-maps/api";
import { useGoogleMaps } from "@/components/maps/use-google-maps";
import type { Stop } from "@/lib/hunts/workspace/types";
import { useReducedMotion } from "@/lib/hooks/use-reduced-motion";
import { cn } from "@/lib/utils/cn";
import { findPlace } from "./find-place";
import { stopName } from "./stop-list";

// Google Maps needs raw hex: brand, juniper, muted ink and ink from globals.css.
const PIN = { selected: "#C2410C", ready: "#2F6B55", open: "#5B6472", found: "#1C2530" } as const;
const PIN_PATH = "M24 54C24 54 44 34 44 21A20 20 0 1 0 4 21C4 34 24 54 24 54Z";
/** BYU campus, when nothing says where the hunt is. */
const FALLBACK_CENTER = { lat: 40.2508, lng: -111.6493 };
const START_ZOOM = 16;
const PLACE_ZOOM = 17;
const MAP_OPTIONS: google.maps.MapOptions = {
  disableDefaultUI: true, zoomControl: true, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false,
};

type LatLng = { lat: number; lng: number };
type FoundPlace = LatLng & { name: string; address: string };

export interface WorkspaceMapProps {
  stops: readonly Stop[];
  selectedId: string | null;
  readyIds: ReadonlySet<string>;
  center: LatLng | null;
  canArrange: boolean;
  adding: boolean;
  onSelect: (id: string) => void;
  onMovePin: (id: string, lat: number, lng: number) => void;
  onAdd: (at: { lat: number | null; lng: number | null; name?: string }) => void;
}

const pinOf = ({ place: { lat, lng } }: Stop): LatLng | null => (lat === null || lng === null ? null : { lat, lng });

export default function WorkspaceMap(props: WorkspaceMapProps) {
  const { stops, selectedId, readyIds, center, canArrange, adding, onSelect, onMovePin, onAdd } = props;
  const { isLoaded, unavailableReason } = useGoogleMaps();
  const reducedMotion = useReducedMotion();
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [found, setFound] = useState<FoundPlace | null>(null);
  // Where the map opens. Fixed after that, so typing never moves it.
  const [opening] = useState<LatLng>(() => center ?? stops.map(pinOf).find((p) => p !== null) ?? FALLBACK_CENTER);
  const route = useMemo(() => stops.flatMap((s) => pinOf(s) ?? []), [stops]);
  const selected = stops.find((s) => s.id === selectedId);
  const selectedPin = selected ? pinOf(selected) : null;

  const moveTo = (to: LatLng, zoom?: number) => {
    if (!map) return;
    if (reducedMotion) map.setCenter(to);
    else map.panTo(to);
    if (zoom) map.setZoom(zoom);
  };

  // Bring a stop chosen in the list into view, but leave the map alone while a visible one is edited or dragged.
  const shownFor = useRef<string | null>(null);
  useEffect(() => {
    if (!map || !selectedPin || shownFor.current === selectedId) return;
    shownFor.current = selectedId;
    if (map.getBounds()?.contains(selectedPin) !== false) return;
    if (reducedMotion) map.setCenter(selectedPin);
    else map.panTo(selectedPin);
  }, [map, selectedId, selectedPin, reducedMotion]);

  if (unavailableReason) {
    return <MapUnavailable reason={unavailableReason} adding={adding} onAdd={() => onAdd(route.at(-1) ?? center ?? { lat: null, lng: null })} />;
  }
  if (!isLoaded) return <div className="flex h-full items-center justify-center bg-map-ground text-base text-themed-muted">Loading the map…</div>;

  const open = (loaded: google.maps.Map) => {
    setMap(loaded);
    if (route.length < 2) return;
    const bounds = new google.maps.LatLngBounds();
    route.forEach((p) => bounds.extend(p));
    loaded.fitBounds(bounds, 72);
  };

  return (
    <div className="relative h-full bg-map-ground">
      <GoogleMap
        mapContainerStyle={{ width: "100%", height: "100%" }}
        center={opening}
        zoom={START_ZOOM}
        onLoad={open}
        options={{ ...MAP_OPTIONS, draggableCursor: adding ? "crosshair" : undefined }}
        onClick={(e) => {
          if (adding && e.latLng) onAdd({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        }}
      >
        <PolylineF
          path={route}
          options={{
            strokeOpacity: 0,
            clickable: false,
            icons: [{ icon: { path: "M 0,-1 0,1", strokeColor: PIN.selected, strokeOpacity: 1, strokeWeight: 3, scale: 1.5 }, offset: "0", repeat: "11px" }],
          }}
        />
        {selectedPin && selected?.place.radius && (
          <CircleF center={selectedPin} radius={selected.place.radius} options={{ clickable: false, fillColor: PIN.selected, fillOpacity: 0.1, strokeColor: PIN.selected, strokeOpacity: 0.5, strokeWeight: 1.5 }} />
        )}
        {stops.map((stop, i) => {
          const pin = pinOf(stop);
          if (!pin) return null;
          const color = stop.id === selectedId ? PIN.selected : readyIds.has(stop.id) ? PIN.ready : PIN.open;
          return (
            <MarkerF
              key={stop.id}
              position={pin}
              draggable
              title={`Stop ${i + 1}, ${stopName(stop)}`}
              zIndex={stop.id === selectedId ? stops.length + 1 : i}
              label={{ text: String(i + 1), color: "#FFFFFF", fontSize: "16px", fontWeight: "700" }}
              icon={{
                path: PIN_PATH, fillColor: color, fillOpacity: 1, strokeColor: "#FFFFFF", strokeWeight: 2.5, scale: 0.92,
                anchor: new google.maps.Point(24, 54), labelOrigin: new google.maps.Point(24, 22),
              }}
              onClick={() => onSelect(stop.id)}
              onDragStart={() => onSelect(stop.id)}
              onDragEnd={(e) => e.latLng && onMovePin(stop.id, e.latLng.lat(), e.latLng.lng())}
            />
          );
        })}
        {found && (
          <MarkerF
            position={found}
            clickable={false}
            title={found.name}
            zIndex={stops.length + 2}
            icon={{ path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: PIN.found, fillOpacity: 1, strokeColor: "#FFFFFF", strokeWeight: 3 }}
          />
        )}
      </GoogleMap>
      <PlaceSearch
        map={map}
        canAdd={canArrange}
        found={found}
        onFound={(place) => {
          setFound(place);
          if (place) moveTo(place, PLACE_ZOOM);
        }}
        onAdd={onAdd}
      />
      <MapHint adding={adding} hasStops={stops.length > 0} onAddHere={() => {
        const middle = map?.getCenter();
        if (middle) onAdd({ lat: middle.lat(), lng: middle.lng() });
      }} />
    </div>
  );
}

interface PlaceSearchProps {
  map: google.maps.Map | null;
  canAdd: boolean;
  found: FoundPlace | null;
  onFound: (place: FoundPlace | null) => void;
  onAdd: WorkspaceMapProps["onAdd"];
}

function PlaceSearch({ map, canAdd, found, onFound, onAdd }: PlaceSearchProps) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const search = async (e: FormEvent) => {
    e.preventDefault();
    const name = query.trim();
    if (!name || busy) return;
    setBusy(true);
    const result = await findPlace(name, map?.getBounds());
    setBusy(false);
    setError(result.ok ? "" : `${result.error} You can also click the map.`);
    onFound(result.ok ? { lat: result.lat, lng: result.lng, name, address: result.address } : null);
  };

  return (
    <div className="absolute inset-x-4 top-4 flex max-w-sm flex-col gap-2">
      <form role="search" onSubmit={search} className="flex rounded-[14px] bg-surface shadow-raised">
        <label htmlFor="workspace-find" className="sr-only">Search for a place</label>
        <input
          id="workspace-find"
          value={query}
          placeholder="Search for a place"
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => {
            setQuery(e.target.value);
            onFound(null);
            setError("");
          }}
          className="min-h-12 min-w-0 flex-1 rounded-[14px] bg-transparent px-4 text-base placeholder:text-themed-muted"
        />
        <button type="submit" disabled={busy} className="min-h-12 rounded-[14px] px-4 text-sm font-semibold text-brand-dark">{busy ? "Searching…" : "Search"}</button>
      </form>
      <div role="status">
        {error && <p className="m-0 rounded-[14px] bg-surface px-4 py-3 text-sm shadow-raised">{error}</p>}
        {found && (
          <div className="flex flex-col items-start gap-2 rounded-[14px] bg-surface p-4 shadow-raised">
            <p className="m-0 text-sm"><strong>{found.name}</strong>{found.address && <span className="block text-themed-muted">{found.address}</span>}</p>
            {canAdd && (
              <button
                type="button"
                onClick={() => {
                  onAdd({ lat: found.lat, lng: found.lng, name: found.name });
                  onFound(null);
                  setQuery("");
                }}
                className="min-h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-white"
              >
                Add a stop here
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MapHint({ adding, hasStops, onAddHere }: { adding: boolean; hasStops: boolean; onAddHere: () => void }) {
  const text = adding ? "Click the map where players should stand." : hasStops ? "Click a pin to edit it, or drag it to move it. The dotted line is the walk." : "Search for a place, or choose Add a stop and click the map.";
  return (
    <>
      {adding && <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white/60" />}
      <div className={cn("absolute bottom-4 left-4 right-16 flex w-fit max-w-[360px] flex-col items-start gap-2 rounded-xl bg-ink px-3.5 py-2.5 text-sm leading-snug text-white", !adding && "pointer-events-none")}>
        <p className="m-0">{text}</p>
        {adding && (
          <button type="button" onClick={onAddHere} className="min-h-11 rounded-lg bg-white/15 px-3 text-sm font-semibold text-white hover:bg-white/25">
            Use the middle of the map
          </button>
        )}
      </div>
    </>
  );
}

/** Building still works without the map: positions can be typed in. */
function MapUnavailable({ reason, adding, onAdd }: { reason: string; adding: boolean; onAdd: () => void }) {
  return (
    <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 bg-map-ground p-6 text-center text-base text-themed-text">
      <p className="m-0 max-w-[44ch]">{reason} You can still write your stops. Set each position under Arrival and safety.</p>
      {adding && <button type="button" onClick={onAdd} className="min-h-12 rounded-[14px] bg-ink px-5 font-semibold text-white">Add the stop</button>}
    </div>
  );
}
