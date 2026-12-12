// True when the spheres overlap: |c1 − c2| < r1 + r2 (strictly less).
// Squared values are compared, so there is no square root.
export function spheresOverlap(c1, r1, c2, r2) {
  const dx = c1.x - c2.x;
  const dy = c1.y - c2.y;
  const dz = c1.z - c2.z;
  const rs = r1 + r2;
  return dx * dx + dy * dy + dz * dz < rs * rs;
}

// The bolt moved from p0 to p1 this frame.
// Returns the t in [0, 1] where it first enters the sphere (c, r), or -1 for no hit.
export function segmentSphere(p0, p1, c, r) {
  // d = direction of travel, f = from the sphere's centre to the start
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const fx = p0.x - c.x,  fy = p0.y - c.y,  fz = p0.z - c.z;

  // |f + t·d|² = r²  →  a·t² + 2b·t + k = 0
  const a = dx * dx + dy * dy + dz * dz;       // d·d
  const b = fx * dx + fy * dy + fz * dz;       // f·d
  const k = fx * fx + fy * fy + fz * fz - r * r; // f·f − r²

  if (k <= 0) return 0;                        // already starts inside the sphere
  if (a === 0) return -1;                      // no length, and outside the sphere

  const disc = b * b - a * k;
  if (disc < 0) return -1;                     // the line misses the sphere

  const t = (-b - Math.sqrt(disc)) / a;        // nearer root: where the bolt enters
  return t >= 0 && t <= 1 ? t : -1;            // t > 1: the hit is beyond this frame's travel
}
