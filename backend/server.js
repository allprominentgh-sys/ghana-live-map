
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
    service: "Ghana Live Map API"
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
        "User-Agent": "GhanaLiveMap/1.0 (development)"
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
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Ghana Live Map API running on port ${PORT}`);
});
