"use strict";

const SUPPORTED = ["Polygon", "LineString"];

function checkPosition(pos, where, errors) {
  if (!Array.isArray(pos) || pos.length < 2) {
    errors.push(`${where} must be a [lng, lat] pair`);
    return;
  }
  const [lng, lat] = pos;
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    errors.push(`${where}[0] ${lng} is not a longitude`);
  }
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) {
    errors.push(`${where}[1] ${lat} is not a latitude — lat and lng may be swapped`);
  }
}

function checkRing(ring, where, errors) {
  if (!Array.isArray(ring)) {
    errors.push(`${where} must be an array of positions`);
    return;
  }
  // Four, not three: a triangle is three corners plus the repeat that closes it.
  if (ring.length < 4) {
    errors.push(`${where} has ${ring.length} positions — a closed ring needs at least 4`);
    return;
  }
  ring.forEach((pos, i) => checkPosition(pos, `${where}[${i}]`, errors));

  const first = ring[0];
  const last = ring[ring.length - 1];
  if (
    Array.isArray(first) &&
    Array.isArray(last) &&
    (first[0] !== last[0] || first[1] !== last[1])
  ) {
    errors.push(`${where} is not closed — repeat the first position as the last`);
  }
}

function asAuthoredGeometry(value, where, errors) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    errors.push(`${where} must be a GeoJSON geometry object`);
    return null;
  }

  const { type, coordinates } = value;
  if (type === "Point") {
    errors.push(`${where}.type "Point" is not authored here — write named lat/lng instead`);
    return null;
  }
  if (!SUPPORTED.includes(type)) {
    errors.push(`${where}.type must be one of [${SUPPORTED.join(", ")}]`);
    return null;
  }
  if (!Array.isArray(coordinates)) {
    errors.push(`${where}.coordinates must be an array`);
    return null;
  }

  const before = errors.length;
  if (type === "LineString") {
    if (coordinates.length < 2) {
      errors.push(`${where}.coordinates must have at least 2 positions`);
    }
    coordinates.forEach((pos, i) =>
      checkPosition(pos, `${where}.coordinates[${i}]`, errors),
    );
  } else {
    if (coordinates.length === 0) {
      errors.push(`${where}.coordinates must have at least one ring`);
    }
    coordinates.forEach((ring, i) =>
      checkRing(ring, `${where}.coordinates[${i}]`, errors),
    );
  }

  if (errors.length > before) return null;
  return { type, coordinates };
}

module.exports = { asAuthoredGeometry, SUPPORTED };
