import * as THREE from 'three';
import { PadShape } from '../engine/sequencerMath';

/**
 * Helper to build a rounded rectangle THREE.Shape centered at (0,0).
 */
function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);

  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/**
 * Helper to build a smoothly rounded polygon (triangle or diamond) centered at (0,0).
 */
function createRoundedPolygonShape(points: [number, number][], cornerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const len2 = Math.hypot(v2x, v2y);

    const r = Math.min(cornerRadius, len1 * 0.35, len2 * 0.35);
    const pStartX = curr[0] + (v1x / len1) * r;
    const pStartY = curr[1] + (v1y / len1) * r;
    const pEndX = curr[0] + (v2x / len2) * r;
    const pEndY = curr[1] + (v2y / len2) * r;

    if (i === 0) {
      shape.moveTo(pStartX, pStartY);
    } else {
      shape.lineTo(pStartX, pStartY);
    }
    shape.quadraticCurveTo(curr[0], curr[1], pEndX, pEndY);
  }
  shape.closePath();
  return shape;
}

/**
 * Builds the beveled matte rectangular chassis geometry for the DÖNER-1 base unit.
 * Centered at X=0, Z=0, resting vertically from Y=0 to Y=height.
 */
export function createBaseChassisGeometry(
  width = 2.48,
  depth = 2.48,
  height = 1.12,
  cornerRadius = 0.14,
): THREE.BufferGeometry {
  const bevel = 0.045;
  const shape = createRoundedRectShape(width - bevel * 2, depth - bevel * 2, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  // Rotate so extrusion runs vertically along +Y, sitting cleanly from Y=0..height
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a precision LatheGeometry platter ring with machined top/bottom chamfers
 * and subtle recessed under-lip so dark acoustic collars show cleanly between rings.
 */
export function createPlatterRingGeometry(
  radius: number,
  height: number,
  innerRadius = 0.14,
): THREE.BufferGeometry {
  const halfH = height / 2;
  const ch = 0.036;
  const lipIn = 0.03;

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(innerRadius, -halfH),
    new THREE.Vector2(radius - lipIn - 0.03, -halfH),
    new THREE.Vector2(radius - lipIn, -halfH + ch * 0.75),
    new THREE.Vector2(radius, -halfH + ch * 1.4),
    new THREE.Vector2(radius, halfH - ch * 1.4),
    new THREE.Vector2(radius - lipIn, halfH - ch * 0.65),
    new THREE.Vector2(radius - lipIn - 0.04, halfH),
    new THREE.Vector2(innerRadius, halfH),
  ];

  const geo = new THREE.LatheGeometry(profile, 64);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the machined brushed stainless-steel top spindle finial matching the reference image:
 * vertical rod + knurled collar nut + stepped notched pin head.
 */
export function createSpindleFinialGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.165, 0.0),
    new THREE.Vector2(0.165, 0.09),
    new THREE.Vector2(0.145, 0.11),
    new THREE.Vector2(0.072, 0.11),
    new THREE.Vector2(0.072, 0.62),
    new THREE.Vector2(0.098, 0.64),
    new THREE.Vector2(0.098, 0.71),
    new THREE.Vector2(0.076, 0.73),
    new THREE.Vector2(0.076, 0.79),
    new THREE.Vector2(0.105, 0.81),
    new THREE.Vector2(0.105, 0.88),
    new THREE.Vector2(0.088, 0.91),
    new THREE.Vector2(0.0, 0.91),
  ];
  const geo = new THREE.LatheGeometry(profile, 36);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the machined stainless-steel mounting flange at the top deck of the base unit.
 */
export function createBaseFlangeGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.08, 0.0),
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.46, 0.045),
    new THREE.Vector2(0.43, 0.065),
    new THREE.Vector2(0.28, 0.065),
    new THREE.Vector2(0.27, 0.19),
    new THREE.Vector2(0.24, 0.22),
    new THREE.Vector2(0.18, 0.22),
    new THREE.Vector2(0.18, 0.27),
    new THREE.Vector2(0.08, 0.27),
  ];
  const geo = new THREE.LatheGeometry(profile, 40);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one of the 5 custom beveled translucent silicone button pad geometries.
 * Centered on X/Y, extruded outward along +Z with smooth dome-like bevels.
 */
export function createPadGeometry(shapeType: PadShape): THREE.BufferGeometry {
  let shape: THREE.Shape;

  switch (shapeType) {
    case 'square':
      shape = createRoundedRectShape(0.215, 0.205, 0.048);
      break;
    case 'circle': {
      shape = new THREE.Shape();
      shape.absarc(0, 0, 0.112, 0, Math.PI * 2, false);
      break;
    }
    case 'triangle': {
      // Equilateral rounded triangle pointing upward
      const r = 0.145;
      shape = createRoundedPolygonShape(
        [
          [0, r * 0.92],
          [-r * 0.92, -r * 0.68],
          [r * 0.92, -r * 0.68],
        ],
        0.042,
      );
      break;
    }
    case 'diamond': {
      const r = 0.138;
      shape = createRoundedPolygonShape(
        [
          [0, r],
          [-r * 0.94, 0],
          [0, -r],
          [r * 0.94, 0],
        ],
        0.036,
      );
      break;
    }
    case 'tallRect':
    default:
      shape = createRoundedRectShape(0.165, 0.255, 0.042);
      break;
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geo.translate(0, 0, -0.02);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the pill-shaped top-cap black playhead selector button geometry.
 */
export function createTopPillButtonGeometry(): THREE.BufferGeometry {
  const shape = createRoundedRectShape(0.068, 0.24, 0.033);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}
