import { GeometryType } from '../types/field';
import { telemetryManager } from '../telemetry/telemetryManager';

export interface LatLonPoint {
  lat: number;
  lon: number;
}

export interface GeometryMetrics {
  vertexCount: number;
  lengthMeters: number;
  areaSqMeters: number;
  centroid: LatLonPoint | null;
}

/**
 * Builds an RFC 7946 GeoJSON Geometry string for POINT, LINESTRING, or POLYGON.
 * Coordinates are [longitude, latitude] per RFC 7946.
 */
export function buildShapeGeoJson(type: GeometryType, vertices: LatLonPoint[]): string | null {
  if (!vertices.length) return null;
  const round = (n: number) => Number(n.toFixed(7));

  if (type === 'POINT') {
    const p = vertices[0];
    return JSON.stringify({ type: 'Point', coordinates: [round(p.lon), round(p.lat)] });
  }
  if (type === 'LINESTRING') {
    if (vertices.length < 2) return null;
    return JSON.stringify({
      type: 'LineString',
      coordinates: vertices.map((p) => [round(p.lon), round(p.lat)]),
    });
  }
  if (type === 'POLYGON') {
    if (vertices.length < 3) return null;
    const ring = vertices.map((p) => [round(p.lon), round(p.lat)]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    return JSON.stringify({
      type: 'Polygon',
      coordinates: [ring],
    });
  }
  return null;
}

/**
 * Parses a GeoJSON Geometry string back into vertices & GeometryType (for rendering / editing).
 */
export function parseGeoJsonVertices(
  raw: string | null | undefined,
): { type: GeometryType; vertices: LatLonPoint[] } | null {
  if (!raw || !raw.trim().startsWith('{')) return null;
  try {
    const obj = JSON.parse(raw);
    if (obj?.type === 'Point' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
      return {
        type: 'POINT',
        vertices: [{ lat: Number(obj.coordinates[1]), lon: Number(obj.coordinates[0]) }],
      };
    }
    if (obj?.type === 'LineString' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
      return {
        type: 'LINESTRING',
        vertices: obj.coordinates.map((c: number[]) => ({ lat: Number(c[1]), lon: Number(c[0]) })),
      };
    }
    if (
      obj?.type === 'Polygon' &&
      Array.isArray(obj.coordinates) &&
      Array.isArray(obj.coordinates[0]) &&
      obj.coordinates[0].length >= 3
    ) {
      const ring: number[][] = obj.coordinates[0];
      const pts = ring.map((c) => ({ lat: Number(c[1]), lon: Number(c[0]) }));
      // Drop duplicate closing point for editor vertices
      if (
        pts.length > 3 &&
        pts[0].lat === pts[pts.length - 1].lat &&
        pts[0].lon === pts[pts.length - 1].lon
      ) {
        pts.pop();
      }
      return { type: 'POLYGON', vertices: pts };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Computes length (meters), area (m² via planar equirectangular shoelace), and centroid.
 */
export function computeGeometryMetrics(
  type: GeometryType,
  vertices: LatLonPoint[],
): GeometryMetrics {
  if (vertices.length === 0) {
    return { vertexCount: 0, lengthMeters: 0, areaSqMeters: 0, centroid: null };
  }
  const avgLat = vertices.reduce((s, p) => s + p.lat, 0) / vertices.length;
  const avgLon = vertices.reduce((s, p) => s + p.lon, 0) / vertices.length;

  let lengthMeters = 0;
  for (let i = 1; i < vertices.length; i++) {
    lengthMeters += telemetryManager.haversineMeters(
      vertices[i - 1].lat,
      vertices[i - 1].lon,
      vertices[i].lat,
      vertices[i].lon,
    );
  }
  if (type === 'POLYGON' && vertices.length >= 3) {
    lengthMeters += telemetryManager.haversineMeters(
      vertices[vertices.length - 1].lat,
      vertices[vertices.length - 1].lon,
      vertices[0].lat,
      vertices[0].lon,
    );
  }

  let areaSqMeters = 0;
  if (type === 'POLYGON' && vertices.length >= 3) {
    const metersPerLat = 111320;
    const metersPerLon = 111320 * Math.cos((avgLat * Math.PI) / 180);
    let sum = 0;
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      const x1 = (a.lon - avgLon) * metersPerLon;
      const y1 = (a.lat - avgLat) * metersPerLat;
      const x2 = (b.lon - avgLon) * metersPerLon;
      const y2 = (b.lat - avgLat) * metersPerLat;
      sum += x1 * y2 - x2 * y1;
    }
    areaSqMeters = Math.abs(sum) / 2;
  }

  return {
    vertexCount: vertices.length,
    lengthMeters: Math.round(lengthMeters),
    areaSqMeters: Math.round(areaSqMeters),
    centroid: { lat: avgLat, lon: avgLon },
  };
}
