import { GeometryType } from '../types/field';
import { telemetryManager } from '../telemetry/telemetryManager';

export interface LatLonPoint {
  lat: number;
  lon: number;
}

export type SingleDrawType = 'POINT' | 'LINESTRING' | 'POLYGON';

export interface DraftShape {
  type: SingleDrawType;
  vertices: LatLonPoint[];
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

function buildShapeGeoJsonObject(
  type: SingleDrawType,
  vertices: LatLonPoint[],
): Record<string, unknown> | null {
  if (!vertices.length) return null;
  const round = (n: number) => Number(n.toFixed(7));

  if (type === 'POINT') {
    const p = vertices[0];
    return { type: 'Point', coordinates: [round(p.lon), round(p.lat)] };
  }
  if (type === 'LINESTRING') {
    if (vertices.length < 2) return null;
    return {
      type: 'LineString',
      coordinates: vertices.map((p) => [round(p.lon), round(p.lat)]),
    };
  }
  if (type === 'POLYGON') {
    if (vertices.length < 3) return null;
    const ring = vertices.map((p) => [round(p.lon), round(p.lat)]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    return { type: 'Polygon', coordinates: [ring] };
  }
  return null;
}

/**
 * Serializes one or more drawn shapes into RFC 7946 GeoJSON:
 * - 1 valid shape  -> Point / LineString / Polygon
 * - 2+ valid shapes -> GeometryCollection
 */
export function buildMultiShapeGeoJson(
  shapes: DraftShape[],
): { geometryType: 'POINT' | 'LINESTRING' | 'POLYGON' | 'GEOMETRYCOLLECTION'; geoJson: string; centroid: LatLonPoint } | null {
  const validPairs: { shape: DraftShape; obj: Record<string, unknown> }[] = [];
  for (const s of shapes) {
    const obj = buildShapeGeoJsonObject(s.type, s.vertices);
    if (obj) validPairs.push({ shape: s, obj });
  }
  if (validPairs.length === 0) return null;

  const allPts = validPairs.flatMap((p) => p.shape.vertices);
  const avgLat = allPts.reduce((sum, p) => sum + p.lat, 0) / allPts.length;
  const avgLon = allPts.reduce((sum, p) => sum + p.lon, 0) / allPts.length;
  const centroid: LatLonPoint = { lat: avgLat, lon: avgLon };

  if (validPairs.length === 1) {
    return {
      geometryType: validPairs[0].shape.type,
      geoJson: JSON.stringify(validPairs[0].obj),
      centroid,
    };
  }

  return {
    geometryType: 'GEOMETRYCOLLECTION',
    geoJson: JSON.stringify({
      type: 'GeometryCollection',
      geometries: validPairs.map((p) => p.obj),
    }),
    centroid,
  };
}

function parseSingleGeoJsonObject(obj: any): DraftShape | null {
  if (!obj || typeof obj !== 'object') return null;
  if (obj.type === 'Point' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
    return {
      type: 'POINT',
      vertices: [{ lat: Number(obj.coordinates[1]), lon: Number(obj.coordinates[0]) }],
    };
  }
  if (obj.type === 'LineString' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
    return {
      type: 'LINESTRING',
      vertices: obj.coordinates.map((c: number[]) => ({ lat: Number(c[1]), lon: Number(c[0]) })),
    };
  }
  if (
    obj.type === 'Polygon' &&
    Array.isArray(obj.coordinates) &&
    Array.isArray(obj.coordinates[0]) &&
    obj.coordinates[0].length >= 3
  ) {
    const ring: number[][] = obj.coordinates[0];
    const pts = ring.map((c) => ({ lat: Number(c[1]), lon: Number(c[0]) }));
    if (
      pts.length > 3 &&
      pts[0].lat === pts[pts.length - 1].lat &&
      pts[0].lon === pts[pts.length - 1].lon
    ) {
      pts.pop();
    }
    return { type: 'POLYGON', vertices: pts };
  }
  return null;
}

/**
 * Parses a GeoJSON string (Point, LineString, Polygon, GeometryCollection, or FeatureCollection)
 * into an array of DraftShape items for editing and display summaries.
 */
export function parseGeoJsonShapes(raw: string | null | undefined): DraftShape[] {
  if (!raw || !raw.trim().startsWith('{')) return [];
  try {
    const obj = JSON.parse(raw);
    const out: DraftShape[] = [];
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'GeometryCollection' && Array.isArray(node.geometries)) {
        node.geometries.forEach(visit);
      } else if (node.type === 'FeatureCollection' && Array.isArray(node.features)) {
        node.features.forEach((f: any) => visit(f?.geometry));
      } else if (node.type === 'Feature' && node.geometry) {
        visit(node.geometry);
      } else {
        const single = parseSingleGeoJsonObject(node);
        if (single) out.push(single);
      }
    };
    visit(obj);
    return out;
  } catch {
    return [];
  }
}

/** Human-readable Turkish summary of shapes, e.g. "1 Çizgi, 3 Nokta" */
export function summarizeShapes(shapes: DraftShape[]): string {
  const pts = shapes.filter((s) => s.type === 'POINT').length;
  const lines = shapes.filter((s) => s.type === 'LINESTRING').length;
  const polys = shapes.filter((s) => s.type === 'POLYGON').length;
  const parts: string[] = [];
  if (lines > 0) parts.push(`${lines} Çizgi`);
  if (pts > 0) parts.push(`${pts} Nokta`);
  if (polys > 0) parts.push(`${polys} Alan`);
  return parts.join(', ');
}
