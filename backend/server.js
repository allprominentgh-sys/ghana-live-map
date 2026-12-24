
import express from "express";
import cors from "cors";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

const GHANA_BOUNDS = {
  south: 4.5,
  north: 11.2,
  west: -3.5,
  east: 1.5
};

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "HOOD MAPS API"
  });
});

app.get("/api/search", async (req, res) => {
  const query = String(req.query.q || "").trim();

  if (query.length < 2 || query.length > 150) {
    return res.status(400).json({
      error: "Enter a place name with 2 to 150 characters."
    });
  }

  try {
    const url = new URL(
      "https://nominatim.openstreetmap.org/search"
    );

    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("countrycodes", "gh");
    url.searchParams.set("limit", "6");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set(
      "viewbox",
      `${GHANA_BOUNDS.west},${GHANA_BOUNDS.north},${GHANA_BOUNDS.east},${GHANA_BOUNDS.south}`
    );

    const response = await fetch(url, {
      headers: {
        "User-Agent": "HoodMaps/1.0 (development)"
      },
      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      throw new Error("Place search service is unavailable.");
    }

    const data = await response.json();

    const places = data
      .filter((place) => {
        const lat = Number(place.lat);
        const lon = Number(place.lon);

        return (
          Number.isFinite(lat) &&
          Number.isFinite(lon) &&
          lat >= GHANA_BOUNDS.south &&
          lat <= GHANA_BOUNDS.north &&
          lon >= GHANA_BOUNDS.west &&
          lon <= GHANA_BOUNDS.east
        );
      })
      .map((place) => ({
        id: String(place.place_id),
        name: place.display_name,
        lat: Number(place.lat),
        lon: Number(place.lon),
        type: place.type || "place"
      }));

    res.json({ places });
  } catch (error) {
    console.error("Search error:", error.message);
    res.status(502).json({
      error: "Unable to search places right now. Please try again."
    });
  }
});


const NEARBY_FILTERS = {
  hospitals: 'node["amenity"~"hospital|clinic"]',
  pharmacies: 'node["amenity"="pharmacy"]',
  fuel: 'node["amenity"="fuel"]',
  atms: 'node["amenity"="atm"]',
  restaurants: 'node["amenity"~"restaurant|cafe|fast_food"]',
  hotels: 'node["tourism"~"hotel|guest_house|hostel"]',
  shopping: 'node["shop"]'
};

app.get("/api/nearby", async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const category = String(req.query.category || "");
  const radius = Math.min(Math.max(Number(req.query.radius) || 3000, 500), 5000);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < GHANA_BOUNDS.south || lat > GHANA_BOUNDS.north ||
      lon < GHANA_BOUNDS.west || lon > GHANA_BOUNDS.east) {
    return res.status(400).json({ error: "Nearby search requires a valid location in Ghana." });
  }
  if (!Object.hasOwn(NEARBY_FILTERS, category)) {
    return res.status(400).json({ error: "Choose a supported nearby category." });
  }
  try {
    const selector = NEARBY_FILTERS[category];
    const query = `[out:json][timeout:20];(${selector}(around:${radius},${lat},${lon}););out center 40;`;
    const response = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "HoodMaps/1.0" },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(25000)
    });
    if (!response.ok) throw new Error("Nearby places service is temporarily unavailable.");
    const data = await response.json();
    const places = (data.elements || []).map(item => {
      const itemLat = Number(item.lat ?? item.center?.lat);
      const itemLon = Number(item.lon ?? item.center?.lon);
      return {
        id: String(item.id),
        name: item.tags?.name || item.tags?.brand || item.tags?.operator || "Unnamed place",
        lat: itemLat, lon: itemLon,
        type: category,
        address: [item.tags?.["addr:street"], item.tags?.["addr:city"]].filter(Boolean).join(", ")
      };
    }).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon));
    res.json({ places, category, radiusMeters: radius, provider: "OpenStreetMap Overpass" });
  } catch (error) {
    console.error("Nearby search error:", error.message);
    res.status(502).json({ error: "Nearby places could not be loaded. Please try again shortly." });
  }
});

app.get("/api/ghana-post-gps", async (req, res) => {
  const address = String(req.query.address || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{2}-?\d{3,4}-?\d{4}$/.test(address)) {
    return res.status(400).json({ error: "Enter a valid GhanaPostGPS address, for example GA-543-0125." });
  }
  if (!process.env.AFRIHEX_API_KEY) {
    return res.status(503).json({ error: "GhanaPostGPS address resolution requires an AfriHex API key configured in Vercel. QR scanning and coordinate QR codes are available now." });
  }
  try {
    const url = new URL("https://api.afrihex.com/v2/lookup");
    url.searchParams.set("address", address);
    const response = await fetch(url, {
      headers: { "X-API-Key": process.env.AFRIHEX_API_KEY, "Accept": "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status === 404 ? 404 : 502).json({ error: data.error?.message || "GhanaPostGPS address could not be resolved." });
    const location = data.data || data;
    const lat = Number(location.center_latitude ?? location.latitude ?? location.lat);
    const lon = Number(location.center_longitude ?? location.longitude ?? location.lng ?? location.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < GHANA_BOUNDS.south || lat > GHANA_BOUNDS.north || lon < GHANA_BOUNDS.west || lon > GHANA_BOUNDS.east) {
      return res.status(502).json({ error: "Address provider returned invalid Ghana coordinates." });
    }
    return res.json({ lat, lon, name: [location.area, location.district, location.region].filter(Boolean).join(", "), address });
  } catch (error) {
    console.error("GhanaPostGPS lookup error:", error.message);
    return res.status(502).json({ error: "GhanaPostGPS lookup is temporarily unavailable." });
  }
});

app.get("/api/route", async (req, res) => {
  const startLat = Number(req.query.startLat);
  const startLon = Number(req.query.startLon);
  const endLat = Number(req.query.endLat);
  const endLon = Number(req.query.endLon);
  const mode = String(req.query.mode || "driving");
  const valid = [[startLat, startLon], [endLat, endLon]].every(([lat, lon]) =>
    Number.isFinite(lat) && Number.isFinite(lon) &&
    lat >= GHANA_BOUNDS.south && lat <= GHANA_BOUNDS.north &&
    lon >= GHANA_BOUNDS.west && lon <= GHANA_BOUNDS.east
  );
  if (!valid) return res.status(400).json({ error: "Both route locations must be within Ghana." });
  if (mode === "transit") return res.status(501).json({ error: "Public transport directions are not available yet because verified Ghana transit route data is not connected." });
  if (mode !== "driving" && mode !== "walking") return res.status(400).json({ error: "Choose driving or walking directions." });

  try {
    if (mode === "walking") {
      const payload = {
        locations: [{ lat: startLat, lon: startLon }, { lat: endLat, lon: endLon }],
        costing: "pedestrian", units: "kilometers",
        directions_options: { units: "kilometers" }
      };
      const response = await fetch("https://valhalla1.openstreetmap.de/route?json=" + encodeURIComponent(JSON.stringify(payload)), { signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw new Error("Walking route service is unavailable.");
      const data = await response.json();
      const leg = data.trip?.legs?.[0];
      if (!leg?.shape) throw new Error("No walking route was found between these locations.");
      let index = 0, lat = 0, lon = 0;
      const decode = (encoded) => {
        const points = [];
        const read = () => {
          let result = 0, shift = 0, byte;
          do {
            if (index >= encoded.length) throw new Error("Invalid walking route geometry.");
            byte = encoded.charCodeAt(index++) - 63;
            result |= (byte & 31) << shift;
            shift += 5;
          } while (byte >= 32);
          return (result & 1) ? ~(result >> 1) : result >> 1;
        };
        while (index < encoded.length) {
          lat += read(); lon += read();
          points.push([lon / 1e6, lat / 1e6]);
        }
        return points;
      };
      return res.json({
        distanceMeters: Number(data.trip.summary.length || 0) * 1000,
        durationSeconds: Number(data.trip.summary.time || 0),
        geometry: { type: "LineString", coordinates: decode(leg.shape) },
        steps: (leg.maneuvers || []).map((step) => ({
          instruction: step.instruction || "Continue along the route",
          distanceMeters: Number(step.length || 0) * 1000
        })),
        mode: "walking", provider: "Valhalla / OpenStreetMap"
      });
    }

    const coords = `${startLon},${startLat};${endLon},${endLat}`;
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=true`, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("Driving route service is unavailable.");
    const data = await response.json();
    if (data.code !== "Ok" || !data.routes?.length) return res.status(404).json({ error: "No driving route was found between these locations." });
    const route = data.routes[0];
    return res.json({
      distanceMeters: route.distance, durationSeconds: route.duration,
      geometry: route.geometry,
      steps: (route.legs || []).flatMap((leg) => (leg.steps || []).map((step) => ({
        instruction: step.maneuver?.type === "arrive" ? "Arrive at your destination" : step.name ? `${step.maneuver?.type || "Continue"} on ${step.name}` : "Continue along the route",
        distanceMeters: step.distance
      }))),
      mode: "driving", provider: "OSRM / OpenStreetMap"
    });
  } catch (error) {
    console.error("Route error:", error.message);
    return res.status(502).json({ error: error instanceof Error ? error.message : "Unable to calculate a route right now. Please try again." });
  }
});
if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Ghana Live Map API running on port ${PORT}`);
  });
}

export default app;
