# HOOD MAPS

**Explore your hood. Find your way.**

HOOD MAPS is a Ghana-focused mapping and route-planning application. It helps people search for places and preview driving and walking routes across Ghana.

## Current technology
- Frontend: React, TypeScript, Vite and React-Leaflet
- Backend: Node.js and Express
- Map data: OpenStreetMap
- Driving directions: OSRM public demo service
- Walking directions: Valhalla public OSM service
- Place search: OpenStreetMap Nominatim, restricted to Ghana

## Current capabilities
- Search for places in Ghana
- Select start and destination points
- Driving and walking route previews
- GPS location and live location tracking
- Light and dark map themes
- Responsive map interface

## Data storage
The current application does not require a database for basic map search and routing. User preferences and favourites can initially be stored locally in the browser. Neon PostgreSQL can be introduced later for accounts, synchronised favourites, saved routes and business listings.

## Development
Install dependencies with npm install, then run npm run dev.

Create a production build with npm run build.

## Data attribution
Map data © OpenStreetMap contributors. Public routing and geocoding services are subject to their respective usage policies and availability.
