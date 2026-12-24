
import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Popup,
  useMap
} from "react-leaflet";
import L from "leaflet";

type Place = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  type: string;
};

type RouteData = {
  distanceMeters: number;
  durationSeconds: number;
  mode?: string;
  provider?: string;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  steps: {
    instruction: string;
    distanceMeters: number;
  }[];
};

const GHANA_CENTER: [number, number] = [7.9465, -1.0232];

function MapResize() {
  const map = useMap();

  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => window.clearTimeout(timer);
  }, [map]);

  return null;
}

function FitRoute({
  points
}: {
  points: [number, number][];
}) {
  const map = useMap();

  useEffect(() => {
    if (points.length > 0) {
      map.fitBounds(points, { padding: [35, 35] });
    }
  }, [map, points]);

  return null;
}

function formatDistance(meters: number) {
  return meters >= 1000
    ? `${(meters / 1000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

function formatDuration(seconds: number) {
  const minutes = Math.round(seconds / 60);

  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  return `${hours} hr ${remainder} min`;
}

export default function App() {
  const [startQuery, setStartQuery] = useState("");
  const [endQuery, setEndQuery] = useState("");
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [startResults, setStartResults] = useState<Place[]>([]);
  const [endResults, setEndResults] = useState<Place[]>([]);
  const [route, setRoute] = useState<RouteData | null>(null);
  const [mode, setMode] = useState("driving");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsPosition, setGpsPosition] = useState<[number, number] | null>(null);
  const [tracking, setTracking] = useState(false);
  const [mapTheme, setMapTheme] = useState<"light" | "dark">("light");
  const [savedPlaces, setSavedPlaces] = useState<Place[]>(() => {
    try { return JSON.parse(localStorage.getItem("hood-maps:favourites") || "[]"); }
    catch { return []; }
  });
  const [nearbyPlaces, setNearbyPlaces] = useState<Place[]>([]);
  const [nearbyCategory, setNearbyCategory] = useState("");
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [lastRerouteAt, setLastRerouteAt] = useState(0);
  const [gpsAddress, setGpsAddress] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [recentPlaces, setRecentPlaces] = useState<Place[]>(() => {
    try { return JSON.parse(localStorage.getItem("hood-maps:recent") || "[]"); }
    catch { return []; }
  });

  useEffect(() => {
    localStorage.setItem("hood-maps:favourites", JSON.stringify(savedPlaces));
  }, [savedPlaces]);

  useEffect(() => {
    localStorage.setItem("hood-maps:recent", JSON.stringify(recentPlaces));
  }, [recentPlaces]);

  function rememberPlace(place: Place) {
    setRecentPlaces(current => [place, ...current.filter(item => item.id !== place.id)].slice(0, 8));
  }

  function toggleFavourite(place: Place) {
    setSavedPlaces(current =>
      current.some(item => item.id === place.id)
        ? current.filter(item => item.id !== place.id)
        : [place, ...current].slice(0, 30)
    );
  }

  function selectSavedPlace(place: Place) {
    choosePlace(place, "start");
  }

  useEffect(() => {
    delete (L.Icon.Default.prototype as any)._getIconUrl;

    L.Icon.Default.mergeOptions({
      iconRetinaUrl:
        "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
      iconUrl:
        "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
      shadowUrl:
        "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png"
    });
  }, []);

  useEffect(() => {
    if (!tracking || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        if (lat >= 4.5 && lat <= 11.2 && lon >= -3.5 && lon <= 1.5) setGpsPosition([lat, lon]);
      },
      () => setError("Live location was interrupted. Check GPS permission and signal."),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [tracking]);

  async function searchPlaces(
    query: string,
    field: "start" | "end"
  ) {
    if (query.trim().length < 2) {
      setError("Enter at least two characters to search.");
      return;
    }

    setError("");

    try {
      const response = await fetch(
        `/api/search?q=${encodeURIComponent(query)}`
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Place search failed.");
      }

      if (field === "start") {
        setStartResults(data.places);
        setEndResults([]);
      } else {
        setEndResults(data.places);
        setStartResults([]);
      }

      if (!data.places.length) {
        setError("No matching places found in Ghana.");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to search."
      );
    }
  }

  function choosePlace(place: Place, field: "start" | "end") {
    rememberPlace(place);
    if (field === "start") {
      setStart(place);
      setStartQuery(place.name);
      setStartResults([]);
    } else {
      setEnd(place);
      setEndQuery(place.name);
      setEndResults([]);
    }

    setRoute(null);
    setError("");
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("GPS is not supported by this browser.");
      return;
    }

    setGpsLoading(true);
    setError("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const place: Place = {
          id: "my-location",
          name: "My current location",
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          type: "gps"
        };

        if (
          place.lat < 4.5 ||
          place.lat > 11.2 ||
          place.lon < -3.5 ||
          place.lon > 1.5
        ) {
          setError("Your current location appears to be outside Ghana.");
          setGpsLoading(false);
          return;
        }

        setStart(place);
        setGpsPosition([place.lat, place.lon]);
        setStartQuery("My current location");
        setRoute(null);
        setGpsLoading(false);
      },
      () => {
        setError(
          "Location access failed. Allow GPS permission and try again."
        );
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }



  async function resolveGpsAddress(raw: string) {
    const address = raw.trim().toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z]{2}-?\d{3,4}-?\d{4}$/.test(address)) {
      throw new Error("Enter a valid GhanaPostGPS code, for example GA-543-0125.");
    }
    const response = await fetch("/api/ghana-post-gps?address=" + encodeURIComponent(address));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "GhanaPostGPS lookup failed.");
    const lat = Number(data.lat), lon = Number(data.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error("The address service returned invalid coordinates.");
    choosePlace({ id: "gps-" + address, name: address + " · " + (data.name || "GhanaPostGPS"), lat, lon, type: "ghanapostgps" }, "end");
    setGpsAddress(address);
  }

  async function acceptQrCode(value: string) {
    setScannerOpen(false);
    const raw = value.trim();
    const patterns = [/geo:([-+]?\d+(?:\.\d+)?),\s*([-+]?\d+(?:\.\d+)?)/i, /@([-+]?\d+(?:\.\d+)?),([-+]?\d+(?:\.\d+)?)/, /^([-+]?\d+(?:\.\d+)?),\s*([-+]?\d+(?:\.\d+)?)$/];
    for (const pattern of patterns) {
      const match = raw.match(pattern);
      if (!match) continue;
      const lat = Number(match[1]), lon = Number(match[2]);
      if (lat >= 4.5 && lat <= 11.2 && lon >= -3.5 && lon <= 1.5) {
        choosePlace({ id: "qr-" + lat + "-" + lon, name: "QR scanned location", lat, lon, type: "qr" }, "end");
        return;
      }
    }
    const code = raw.match(/[A-Z]{2}-?\d{3,4}-?\d{4}/i);
    if (code) {
      setGpsAddress(code[0].toUpperCase());
      try { await resolveGpsAddress(code[0]); }
      catch (err) { setError(err instanceof Error ? err.message : "Could not resolve scanned address."); }
      return;
    }
    setError("QR scanned, but it does not contain a GhanaPostGPS code or recognised Ghana map coordinates.");
  }

  useEffect(() => {
    if (!scannerOpen) return;
    const scanner = new Html5Qrcode("hood-qr-reader");
    scannerRef.current = scanner;
    let active = true;
    scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 230, height: 230 } },
      (decoded) => {
        if (!active) return;
        active = false;
        void scanner.stop().catch(() => undefined);
        void acceptQrCode(decoded);
      },
      () => undefined
    ).catch(() => { if (active) setError("Camera could not start. Allow camera permission and retry."); });
    return () => {
      active = false;
      if (scanner.isScanning) void scanner.stop().catch(() => undefined);
    };
  }, [scannerOpen]);

  useEffect(() => {
    if (!tracking || !gpsPosition || !route || !end || loading || rerouting || route.geometry.coordinates.length < 2) return;
    const scale = Math.cos(gpsPosition[0] * Math.PI / 180);
    let nearest = Infinity;
    for (const point of route.geometry.coordinates) {
      const dx = (point[0] - gpsPosition[1]) * 111320 * scale;
      const dy = (point[1] - gpsPosition[0]) * 110540;
      nearest = Math.min(nearest, Math.hypot(dx, dy));
    }
    if (nearest < 90 || Date.now() - lastRerouteAt < 20000) return;
    setLastRerouteAt(Date.now());
    setRerouting(true);
    const params = new URLSearchParams({
      startLat: String(gpsPosition[0]), startLon: String(gpsPosition[1]),
      endLat: String(end.lat), endLon: String(end.lon), mode
    });
    fetch("/api/route?" + params).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Rerouting failed.");
      setRoute(data);
      setStart({ id: "my-location", name: "Current GPS location", lat: gpsPosition[0], lon: gpsPosition[1], type: "gps" });
      setStartQuery("Current GPS location");
      setError("");
    }).catch(err => setError(err instanceof Error ? "Off route: " + err.message : "Off route: rerouting failed."))
      .finally(() => setRerouting(false));
  }, [tracking, gpsPosition, route, end, loading, rerouting, mode, lastRerouteAt]);

  async function searchNearby(category: string) {
    setNearbyCategory(category);
    setNearbyLoading(true);
    setError("");
    const load = async (lat: number, lon: number) => {
      const response = await fetch(`/api/nearby?lat=${lat}&lon=${lon}&category=${encodeURIComponent(category)}&radius=3000`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Nearby search failed.");
      setNearbyPlaces(data.places || []);
    };
    try {
      if (gpsPosition) {
        await load(gpsPosition[0], gpsPosition[1]);
      } else {
        if (!navigator.geolocation) throw new Error("GPS is not supported by this browser.");
        const position = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000 })
        );
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        if (lat < 4.5 || lat > 11.2 || lon < -3.5 || lon > 1.5) throw new Error("Nearby search is currently available within Ghana.");
        setGpsPosition([lat, lon]);
        await load(lat, lon);
      }
    } catch (err) {
      setNearbyPlaces([]);
      setError(err instanceof Error ? err.message : "Unable to find nearby places.");
    } finally {
      setNearbyLoading(false);
    }
  }

  function chooseNearbyPlace(place: Place) {
    choosePlace(place, "end");
    setEndQuery(place.name);
  }

  useEffect(() => {
    if (!tracking || !gpsPosition || !route || !end || loading || rerouting || route.geometry.coordinates.length < 2) return;
    const scale = Math.cos(gpsPosition[0] * Math.PI / 180);
    let nearest = Infinity;
    for (const point of route.geometry.coordinates) {
      const dx = (point[0] - gpsPosition[1]) * 111320 * scale;
      const dy = (point[1] - gpsPosition[0]) * 110540;
      nearest = Math.min(nearest, Math.hypot(dx, dy));
    }
    if (nearest < 90 || Date.now() - lastRerouteAt.current < 20000) return;
    lastRerouteAt.current = Date.now();
    setRerouting(true);
    const params = new URLSearchParams({ startLat: String(gpsPosition[0]), startLon: String(gpsPosition[1]), endLat: String(end.lat), endLon: String(end.lon), mode });
    fetch("/api/route?" + params).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Rerouting failed.");
      setRoute(data);
      setStart({ id: "my-location", name: "Current GPS location", lat: gpsPosition[0], lon: gpsPosition[1], type: "gps" });
      setStartQuery("Current GPS location");
      setError("");
    }).catch(err => setError(err instanceof Error ? "Off route: " + err.message : "Off route: rerouting failed."))
      .finally(() => setRerouting(false));
  }, [tracking, gpsPosition, route, end, loading, rerouting, mode]);

  async function calculateRoute() {
    if (!start || !end) {
      setError("Select both a starting point and a destination.");
      return;
    }

    if (mode === "transit") {
      setError("Public transport directions are not available yet because verified Ghana transit route data is not connected.");
      return;
    }

    setLoading(true);
    setError("");
    setRoute(null);

    try {
      const params = new URLSearchParams({
        startLat: String(start.lat),
        startLon: String(start.lon),
        endLat: String(end.lat),
        endLon: String(end.lon),
        mode
      });

      const response = await fetch(`/api/route?${params}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Route calculation failed.");
      }

      setRoute(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to calculate your route."
      );
    } finally {
      setLoading(false);
    }
  }

  const routePoints: [number, number][] =
    route?.geometry.coordinates.map(
      ([lon, lat]) => [lat, lon]
    ) || [];

  return (
    <main className="app-shell">
      <header className="topbar">
        <img className="brand-logo" src="/hood-maps.svg" alt="HOOD MAPS logo" />
        <div>
          <h1>HOOD MAPS</h1>
          <p>Explore your hood. Find your way.</p>
        </div>
        <span className="ghana-tag">GHANA ONLY</span>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <h2>Plan your route</h2>
          <p className="muted">
            Search for streets, towns, landmarks and stations in Ghana.
          </p>

          <div className="field">
            <label htmlFor="start">Starting point</label>
            <div className="search-row">
              <input
                id="start"
                value={startQuery}
                onChange={(event) => {
                  setStartQuery(event.target.value);
                  setStart(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void searchPlaces(startQuery, "start");
                  }
                }}
                placeholder="e.g. Circle, Accra"
              />
              <button
                onClick={() => void searchPlaces(startQuery, "start")}
                aria-label="Search starting point"
              >
                Search
              </button>
            </div>
            <button
              className="gps-button"
              onClick={useMyLocation}
              disabled={gpsLoading}
            >
              {gpsLoading ? "Finding location..." : "◎ Use my GPS location"}
            </button>

            {startResults.length > 0 && (
              <div className="results">
                {startResults.map((place) => (
                  <button
                    className="result"
                    key={place.id}
                    onClick={() => choosePlace(place, "start")}
                  >
                    {place.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="end">Destination</label>
            <div className="search-row">
              <input
                id="end"
                value={endQuery}
                onChange={(event) => {
                  setEndQuery(event.target.value);
                  setEnd(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void searchPlaces(endQuery, "end");
                  }
                }}
                placeholder="e.g. Kotoka Airport"
              />
              <button
                onClick={() => void searchPlaces(endQuery, "end")}
                aria-label="Search destination"
              >
                Search
              </button>
            </div>

            {endResults.length > 0 && (
              <div className="results">
                {endResults.map((place) => (
                  <button className="result" key={place.id} onClick={() => choosePlace(place, "end")}>{place.name}</button>
                ))}
              </div>
            )}
            <div className="gps-qr-tools">
              <input value={gpsAddress} onChange={event => setGpsAddress(event.target.value)} placeholder="GhanaPostGPS: GA-543-0125" aria-label="GhanaPostGPS address" />
              <button onClick={() => void resolveGpsAddress(gpsAddress).catch(err => setError(err instanceof Error ? err.message : "Address lookup failed."))}>Resolve</button>
              <button onClick={() => { setError(""); setScannerOpen(true); }}>Scan QR</button>
            </div>
          </div>
          {scannerOpen && <section className="qr-scanner-panel"><div className="saved-heading"><h3>Scan QR code</h3><button className="save-toggle" onClick={() => setScannerOpen(false)}>Close</button></div><div id="hood-qr-reader" /><p className="muted small">Point your camera at a GhanaPostGPS or map-location QR code.</p></section>}

          <section className="nearby-panel">
            <div className="saved-heading"><h3>⌖ Explore nearby</h3><span>Within 3 km</span></div>
            <div className="nearby-grid">
              {[
                ["hospitals", "✚ Hospitals"], ["pharmacies", "＋ Pharmacies"],
                ["fuel", "⛽ Fuel"], ["atms", "▣ ATMs"],
                ["restaurants", "☕ Restaurants"], ["hotels", "⌂ Hotels"],
                ["shopping", "▤ Shopping"]
              ].map(([key, label]) => (
                <button key={key} className={nearbyCategory === key ? "nearby-chip selected" : "nearby-chip"} onClick={() => void searchNearby(key)} disabled={nearbyLoading}>{label}</button>
              ))}
            </div>
            {nearbyLoading && <p className="muted small">Finding places near you…</p>}
            {!nearbyLoading && nearbyCategory && nearbyPlaces.length === 0 && !error && <p className="muted small">No mapped places found in this area.</p>}
            {nearbyPlaces.length > 0 && (
              <div className="nearby-results">
                {nearbyPlaces.map(place => (
                  <button className="nearby-result" key={place.id} onClick={() => chooseNearbyPlace(place)}>
                    <span>{place.name}</span><small>Use as destination</small>
                  </button>
                ))}
              </div>
            )}
            <p className="muted small">Listings use OpenStreetMap data and may be incomplete.</p>
          </section>

          <div className="field">
            <label htmlFor="mode">Travel method</label>
            <select
              id="mode"
              value={mode}
              onChange={(event) => setMode(event.target.value)}
            >
              <option value="driving">Driving</option>
              <option value="walking">Walking</option>
              <option value="transit">Public transport (not yet available)</option>
            </select>
          </div>

          <button
            className="route-button"
            onClick={() => void calculateRoute()}
            disabled={loading}
          >
            {loading ? "Calculating route..." : "Find route"}
          </button>

          {rerouting && <p className="reroute-message">You moved away from the route. Recalculating from your current GPS location…</p>}
          {error && <p className="error-message">{error}</p>}

          {route && (
            <section className="route-summary">
              <h3>{route.mode === "walking" ? "Walking route" : "Driving route"}</h3>
              <div className="stats">
                <div>
                  <strong>{formatDistance(route.distanceMeters)}</strong>
                  <span>Distance</span>
                </div>
                <div>
                  <strong>{formatDuration(route.durationSeconds)}</strong>
                  <span>Estimated time</span>
                </div>
              </div>
              <p className="muted small">
                Estimates can differ from real travel times and traffic.
              </p>
              <h3>Route steps</h3>
              <ol className="steps">
                {route.steps.slice(0, 12).map((step, index) => (
                  <li key={`${index}-${step.instruction}`}>
                    {step.instruction}
                    <span>{formatDistance(step.distanceMeters)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <p className="disclaimer">
            Map data © OpenStreetMap contributors. Route estimates use the
            public OSRM demo service.
          </p>
        </aside>

        <section className="map-panel" aria-label="Map of Ghana">
          <MapContainer
            center={GHANA_CENTER}
            zoom={7}
            minZoom={5}
            maxZoom={19}
            scrollWheelZoom
            className="map"
          >
            <MapResize />
            <TileLayer
              detectRetina={true}
              keepBuffer={3}
              updateWhenIdle={true}
              updateWhenZooming={false}
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; CARTO'
              url={mapTheme === "dark" ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png" : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"}
            />

            {gpsPosition && (
              <Marker position={gpsPosition}><Popup>Your live location</Popup></Marker>
            )}
            {nearbyPlaces.map(place => (
              <Marker key={`nearby-${place.id}`} position={[place.lat, place.lon]}>
                <Popup>{place.name}<br /><button className="save-toggle" onClick={() => chooseNearbyPlace(place)}>Use as destination</button></Popup>
              </Marker>
            ))}

            {start && (
              <Marker position={[start.lat, start.lon]}>
                <Popup>Starting point: {start.name}</Popup>
              </Marker>
            )}

            {end && (
              <Marker position={[end.lat, end.lon]}>
                <Popup><div className="marker-popup"><strong>Destination</strong><br />{end.name}<button className={savedPlaces.some(item => item.id === end.id) ? "save-toggle active" : "save-toggle"} onClick={() => toggleFavourite(end)}>{savedPlaces.some(item => item.id === end.id) ? "★ Saved" : "☆ Save place"}</button></div></Popup>
              </Marker>
            )}

            {routePoints.length > 0 && (
              <>
                <Polyline
                  positions={routePoints}
                  pathOptions={{ color: "#155eef", weight: 5 }}
                />
                <FitRoute points={routePoints} />
              </>
            )}
          </MapContainer>

          <div className="map-tools">
            <button onClick={() => setMapTheme((theme) => theme === "light" ? "dark" : "light")} aria-label="Switch map theme">{mapTheme === "light" ? "☾ Dark map" : "☀ Light map"}</button>
            <button onClick={() => setTracking((value) => !value)} aria-pressed={tracking}>{tracking ? "● Live GPS on" : "◎ Start live GPS"}</button>
          </div>
          <div className="map-label">
            <span className="live-dot" />
            {tracking ? "Live location tracking" : "Ghana map"}
          </div>
        </section>
      </section>
    </main>
  );
}
