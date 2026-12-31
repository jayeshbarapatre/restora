# Self-Hosted OSRM Road Routing for Restora

Restora uses **OpenStreetMap + self-hosted OSRM** (`osrm/osrm-backend`) for road-distance delivery calculation.
Google Maps API is strictly prohibited.

## Setup

1. Run `./prepare-osrm.sh` (requires Docker and downloads free Geofabrik `.osm.pbf` map data).
2. Start the routing container on port `5000`:
   ```bash
   docker run -d --name restora-osrm -p 5000:5000 -v $(pwd)/osrm-data:/data osrm/osrm-backend osrm-routed --algorithm mld /data/region-latest.osrm
   ```
3. Set `OSRM_BASE_URL=http://127.0.0.1:5000` in `.env` (default).

If OSRM is unreachable, the API explicitly returns `503 ROUTING_SERVICE_UNAVAILABLE` rather than falling back to straight-line distance.
