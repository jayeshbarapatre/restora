#!/usr/bin/env bash
set -euo pipefail

# Self-hosted OSRM map preparation script for Restora
# Example Gujarat / India extract from Geofabrik (free, open-source OpenStreetMap data)
OSRM_DATA_DIR="${OSRM_DATA_DIR:-./osrm-data}"
OSM_PBF_URL="${OSM_PBF_URL:-https://download.geofabrik.de/asia/india/gujarat-latest.osm.pbf}"
OSM_PBF_FILE="$OSRM_DATA_DIR/region-latest.osm.pbf"

mkdir -p "$OSRM_DATA_DIR"

if [ ! -f "$OSM_PBF_FILE" ]; then
  echo "Downloading OSM extract from $OSM_PBF_URL..."
  curl -L "$OSM_PBF_URL" -o "$OSM_PBF_FILE"
fi

docker run --rm -t -v "$(pwd)/$OSRM_DATA_DIR:/data" osrm/osrm-backend osrm-extract -p /opt/car.lua /data/region-latest.osm.pbf
docker run --rm -t -v "$(pwd)/$OSRM_DATA_DIR:/data" osrm/osrm-backend osrm-partition /data/region-latest.osrm
docker run --rm -t -v "$(pwd)/$OSRM_DATA_DIR:/data" osrm/osrm-backend osrm-customize /data/region-latest.osrm

echo "OSRM data prepared in $OSRM_DATA_DIR. Start with:"
echo "  docker run -t -i -p 5000:5000 -v \$(pwd)/$OSRM_DATA_DIR:/data osrm/osrm-backend osrm-routed --algorithm mld /data/region-latest.osrm"
