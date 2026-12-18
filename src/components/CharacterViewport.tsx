import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { PhenotypeConfig, Visual3DHints } from '../types/makehuman.ts';

export type ShadingMode = 'noir_toon' | 'textured' | 'clay' | 'wireframe';
export type CameraPreset = 'front' | 'threeQuarter' | 'face' | 'back';

export interface CharacterViewportHandle {
  capturePng: () => string | null;
}

interface CharacterViewportProps {
  phenotype: PhenotypeConfig;
  hints: Visual3DHints;
  characterName: string;
  onExportPng?: (dataUrl: string) => void;
  onExportSheet?: (dataUrl: string) => void;
}

function shadeHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  if (factor < 0) {
    c.lerp(new THREE.Color('#12151C'), Math.min(1, -factor));
  } else {
    c.lerp(new THREE.Color('#FFF5EA'), Math.min(1, factor));
  }
  return `#${c.getHexString()}`;
}

function createPainterlyClothTexture(
  hexColor: string,
  secondaryHex = hexColor,
  pattern: 'solid' | 'gradient' | 'striped' | 'paneled' = 'solid',
  isArmor = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (pattern === 'gradient') {
    grad.addColorStop(0, shadeHex(hexColor, 0.1));
    grad.addColorStop(0.55, hexColor);
    grad.addColorStop(1, secondaryHex);
  } else {
    grad.addColorStop(0, shadeHex(hexColor, 0.16));
    grad.addColorStop(0.5, hexColor);
    grad.addColorStop(1, shadeHex(hexColor, -0.3));
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (pattern === 'striped') {
    ctx.fillStyle = secondaryHex;
    ctx.globalAlpha = 0.75;
    for (let y = 24; y < 512; y += 64) {
      ctx.fillRect(0, y, 512, 20);
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'paneled') {
    // Symmetric lateral seam trim bands
    ctx.fillStyle = secondaryHex;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(112, 0, 34, 512);
    ctx.fillRect(366, 0, 34, 512);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(10, 11, 18, 0.72)';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(112, 0);
    ctx.lineTo(112, 512);
    ctx.moveTo(146, 0);
    ctx.lineTo(146, 512);
    ctx.moveTo(366, 0);
    ctx.lineTo(366, 512);
    ctx.moveTo(400, 0);
    ctx.lineTo(400, 512);
    ctx.stroke();
  }

  // Subtle woven comic paper/fabric tooth
  for (let i = 0; i < 32; i++) {
    const y = 16 * i;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(8,10,16,0.05)';
    ctx.fillRect(0, y, 512, 6);
  }

  // Telltale Wolf Among Us tapered comic ink fold wedges & tension slashes
  for (let i = 0; i < 7; i++) {
    const y = 38 + i * 70;
    ctx.fillStyle = isArmor ? 'rgba(255,255,255,0.14)' : 'rgba(10, 11, 18, 0.42)';
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.quadraticCurveTo(185, y + 18, 484, y + 4);
    ctx.quadraticCurveTo(185, y + 12, 28, y + 3.5);
    ctx.closePath();
    ctx.fill();

    // Short graphic-novel ink hatch ticks along fold underside
    ctx.strokeStyle = isArmor ? 'rgba(255,255,255,0.18)' : 'rgba(10, 11, 18, 0.36)';
    ctx.lineWidth = 1.6;
    for (let h = 0; h < 6; h++) {
      const hx = 64 + ((i * 53 + h * 18) % 390);
      ctx.beginPath();
      ctx.moveTo(hx, y + 6);
      ctx.lineTo(hx - 7, y + 19);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(pattern === 'paneled' ? 1 : 2, 2);
  return tex;
}

function createPainterlyHairTexture(hairHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, shadeHex(hairHex, 0.24));
  grad.addColorStop(0.42, hairHex);
  grad.addColorStop(1, shadeHex(hairHex, -0.36));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Graphic-novel crisp ink strand separation + stylized highlight ribbons
  for (let x = 5; x < 256; x += 14) {
    const isInk = x % 28 < 14;
    ctx.strokeStyle = isInk ? 'rgba(8, 9, 15, 0.48)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = isInk ? 2.1 : 2.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + 6, 128, x - 3, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createComicIrisTexture(eyeHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const cx = 128;
  const cy = 128;

  const rad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 124);
  rad.addColorStop(0, shadeHex(eyeHex, 0.28));
  rad.addColorStop(0.58, eyeHex);
  rad.addColorStop(0.86, shadeHex(eyeHex, -0.45));
  rad.addColorStop(1, '#090B12');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 256, 256);

  // Radial comic iris fibers
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(10,12,20,0.34)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
    ctx.lineTo(cx + Math.cos(a) * 114, cy + Math.sin(a) * 114);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.26)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Custom Telltale / The Wolf Among Us Graphic Novel Noir ShaderMaterial:
 * - Crisp 2-step cel terminator with rich indigo/noir shadow tint
 * - Screen-space comic ink cross-hatching etched into shadows
 * - Grazing silhouette Fresnel rim lights (warm amber key + cool Fabletown cyan)
 * - Paired PBR fallback attached at userData.exportMat for clean .GLB export
 */
function createWolfNoirMaterial(opts: {
  color: string;
  map: THREE.Texture | null;
  kind?: 'skin' | 'cloth' | 'hair' | 'leather' | 'metal' | 'eye';
  roughness?: number;
  metalness?: number;
}): THREE.ShaderMaterial {
  const isSkin = opts.kind === 'skin';
  const isHair = opts.kind === 'hair';
  const isLeatherOrMetal = opts.kind === 'leather' || opts.kind === 'metal';
  const specIntensity =
    opts.kind === 'metal' ? 0.52 : opts.kind === 'leather' ? 0.24 : isHair ? 0.16 : 0.04;
  const shininess = opts.kind === 'metal' ? 28.0 : isLeatherOrMetal ? 18.0 : 12.0;

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(opts.map ? '#ffffff' : opts.color) },
      uMap: { value: opts.map },
      uHasMap: { value: opts.map ? 1.0 : 0.0 },
      uShadowTint: {
        value: new THREE.Color(isSkin ? '#7A688A' : '#4C5278'),
      },
      uHatchStrength: { value: isSkin ? 0.13 : 0.22 },
      uSpecIntensity: { value: specIntensity },
      uShininess: { value: shininess },
      uKeyDir: { value: new THREE.Vector3(2.8, 4.2, 3.2).normalize() },
      uBackFillDir: { value: new THREE.Vector3(-2.4, 2.8, -3.0).normalize() },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uShadowTint;
      uniform float uHatchStrength;
      uniform float uSpecIntensity;
      uniform float uShininess;
      uniform vec3 uKeyDir;
      uniform vec3 uBackFillDir;

      varying vec2 vUv;
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDir);
        vec3 L = normalize(uKeyDir);
        vec3 LB = normalize(uBackFillDir);

        vec3 baseCol = uColor;
        if (uHasMap > 0.5) {
          baseCol *= texture2D(uMap, vUv).rgb;
        }

        float ndotl = dot(N, L);
        float backNdotL = max(dot(N, LB), 0.0);

        // Crisp Telltale 2-band cel terminator + warm bounce fill on the back
        float keyBand = smoothstep(0.02, 0.15, ndotl);
        float midBand = smoothstep(-0.42, -0.1, ndotl);

        vec3 shadowCol = baseCol * uShadowTint;
        vec3 midCol = mix(shadowCol, baseCol * 0.84, 0.55);
        vec3 litCol = baseCol * vec3(1.03, 0.99, 0.94);

        vec3 shaded = mix(shadowCol, midCol, midBand);
        shaded = mix(shaded, litCol, keyBand);

        // Balanced rear studio bounce so the back maintains true garment & skin color
        shaded += baseCol * backNdotL * 0.28;

        // Screen-space comic ink cross-hatching inside shadow terminator & core shadow
        float hatchZone = (1.0 - keyBand) * smoothstep(-0.85, 0.18, ndotl);
        float hatch1 = smoothstep(0.55, 0.86, sin((gl_FragCoord.x + gl_FragCoord.y) * 1.15));
        float deepZone = 1.0 - smoothstep(-0.55, -0.18, ndotl);
        float hatch2 = smoothstep(0.62, 0.9, sin((gl_FragCoord.x - gl_FragCoord.y) * 1.15)) * deepZone;
        float inkHatch = clamp(hatch1 * hatchZone + hatch2 * 0.75, 0.0, 1.0);
        shaded *= (1.0 - inkHatch * uHatchStrength);

        // Cel-stepped specular accent for leather, metal, and hair sheen
        vec3 H = normalize(L + V);
        float ndoth = max(dot(N, H), 0.0);
        float spec = smoothstep(0.84, 0.92, pow(ndoth, uShininess)) * uSpecIntensity * keyBand;
        shaded += vec3(1.0, 0.96, 0.88) * spec;

        // Fabletown grazing Fresnel rim light (strictly along outer silhouette edges)
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        float rimMask = smoothstep(0.42, 0.74, fresnel);
        float warmSide = smoothstep(-0.15, 0.5, N.x);
        vec3 rimTint = mix(vec3(0.28, 0.82, 0.98) * 0.42, vec3(1.0, 0.74, 0.36) * 0.32, warmSide);
        shaded += rimTint * rimMask;

        gl_FragColor = vec4(shaded, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // Attach clean PBR twin material for Blender/Godot .GLB export
  mat.userData.exportMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.map ? '#ffffff' : opts.color),
    map: opts.map ?? undefined,
    roughness: opts.roughness ?? 0.86,
    metalness: opts.metalness ?? 0.02,
  });

  return mat;
}

function createOutlineMaterial(thickness = 0.0032): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#07080D') },
      uOutlineWidth: { value: thickness },
    },
    vertexShader: `
      uniform float uOutlineWidth;
      void main() {
        vec3 n = length(normal) > 0.0001 ? normalize(normal) : vec3(0.0, 1.0, 0.0);
        vec3 displaced = position + n * uOutlineWidth;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
  });
}

function addOutlineClone(mesh: THREE.Mesh, outlineMat: THREE.Material) {
  const outline = new THREE.Mesh(mesh.geometry, outlineMat);
  outline.position.copy(mesh.position);
  outline.rotation.copy(mesh.rotation);
  outline.scale.copy(mesh.scale);
  outline.userData.isOutlineHull = true;
  mesh.parent?.add(outline);
}

function disposeGroup(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
        if ('gradientMap' in m && m.gradientMap instanceof THREE.Texture) m.gradientMap.dispose();
        if (m instanceof THREE.ShaderMaterial && m.uniforms?.uMap?.value instanceof THREE.Texture) {
          m.uniforms.uMap.value.dispose();
        }
        if (m.userData?.exportMat instanceof THREE.Material) {
          m.userData.exportMat.dispose();
        }
        m.dispose();
      }
    }
  });
}

/**
 * Sweeps a closed, smoothly tapered organic ribbon/strand along a 3D curve
 * using parallel transport frames (no Frenet twist kinks, pinched rounded ends).
 */
function buildTaperedSweepGeometry(
  curve: THREE.CatmullRomCurve3,
  radiusAt: (t: number) => number,
  flatRatio = 1.0,
  tubularSegs = 14,
  radialSegs = 10
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const pt = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Smooth round cap taper at the very start & tip
    const endCap = i === 0 || i === tubularSegs ? 0.0004 : radiusAt(t);

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);

      const vx = pt.x + endCap * (cos * N.x * flatRatio + sin * B.x);
      const vy = pt.y + endCap * (cos * N.y * flatRatio + sin * B.y);
      const vz = pt.z + endCap * (cos * N.z * flatRatio + sin * B.z);

      positions.push(vx, vy, vz);
      uvs.push(j / radialSegs, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Continuous organic torso from pelvis saddle through waist, ribcage, bust/pectorals,
 * clavicles, and sloped trapezius shoulders (no hard cylinder rim).
 */
/**
 * Shared anatomical torso & bust/musculature evaluator used by both the base body mesh
 * and fitted garment shells so clothes drape organically without clipping or flattening anatomy.
 */
function evaluateTorsoProfile(
  t: number,
  angle: number,
  shoulderW: number,
  chestD: number,
  waistW: number,
  hipW: number,
  gender: number,
  muscle: number,
  weight: number,
  skirtFlare = 0,
  isGarmentShell = false
): { rx: number; rz: number; spineS: number } {
  const smoothstep = (edge0: number, edge1: number, x: number) => {
    const k = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return k * k * (3 - 2 * k);
  };

  const cosT = Math.cos(angle);
  const sinT = Math.sin(angle);
  const frontFactor = Math.max(0, sinT);
  const backFactor = Math.max(0, -sinT);
  const absX = Math.abs(cosT);

  // Horizontal X-width silhouette (hips -> waist -> ribcage -> shoulders -> trapezius)
  let rx = hipW;
  if (t < 0) {
    const drop = Math.min(1.1, -t);
    rx = hipW * (1.0 + drop * (0.28 + skirtFlare * 0.35));
  } else if (t < 0.16) {
    rx = THREE.MathUtils.lerp(hipW * 0.9, hipW * 1.03, smoothstep(0, 0.16, t));
  } else if (t < 0.42) {
    rx = THREE.MathUtils.lerp(hipW * 1.03, waistW, smoothstep(0.16, 0.42, t));
  } else if (t < 0.84) {
    // Latissimus dorsi V-taper flare boosted by muscle
    const latFlare = muscle * 0.015 * Math.sin(smoothstep(0.42, 0.84, t) * Math.PI);
    rx = THREE.MathUtils.lerp(waistW, shoulderW, smoothstep(0.42, 0.84, t)) + latFlare;
  } else {
    rx = THREE.MathUtils.lerp(shoulderW, 0.056 + muscle * 0.012, smoothstep(0.84, 1.0, t));
  }

  // Base Z-depth ribcage + pelvis + S-curve posture
  let rz =
    t < 0
      ? chestD * (0.86 + Math.min(1.1, -t) * (0.24 + skirtFlare * 0.28))
      : chestD * (0.68 + 0.32 * Math.sin(smoothstep(0.05, 0.96, t) * Math.PI));
  const spineS =
    t < 0
      ? Math.sin(-0.32 * Math.PI * 1.25) * 0.012 * Math.max(0, 1 + t * 1.4)
      : Math.sin((t - 0.32) * Math.PI * 1.25) * 0.013;

  // 1) Bilateral Female Teardrop Breasts (distinct left & right lobes + central sternum valley)
  const femFactor = Math.max(0, 1 - gender * 1.18);
  if (femFactor > 0.02 && t > 0.48 && t < 0.78 && frontFactor > 0.12) {
    const uV = THREE.MathUtils.clamp((t - 0.48) / 0.3, 0, 1);
    // Natural teardrop vertical curve: fuller lower pole around uV ~ 0.38
    const vertShape = Math.sin(Math.pow(uV, 0.72) * Math.PI);
    const lobeCenter = 0.46;
    const latLobe = Math.exp(-Math.pow((absX - lobeCenter) / 0.27, 2));
    // Subtle fabric bridge across sternum on clothing shells vs crisp valley on skin
    const sternumBridge = isGarmentShell ? Math.exp(-Math.pow(absX / 0.22, 2)) * 0.42 : 0;
    const cleavageDip = isGarmentShell ? 0.55 : 0.15;
    const centerMask = THREE.MathUtils.lerp(cleavageDip, 1.0, smoothstep(0.04, 0.3, absX));
    const bustProj = femFactor * (0.044 + weight * 0.013 + muscle * 0.005);
    rz += bustProj * vertShape * (latLobe * centerMask + sternumBridge) * Math.pow(frontFactor, 0.85);
    // Slight outer breast fullness on X width
    rx += femFactor * 0.009 * vertShape * latLobe * frontFactor;
  }

  // 2) Male / Athletic Pectoral Plates (crisp lower pec shelf + sternum line)
  const pecFactor = Math.max(0, gender * 0.78 + muscle * 0.65 - femFactor * 0.6);
  if (pecFactor > 0.05 && t > 0.54 && t < 0.81 && frontFactor > 0.15) {
    const uP = THREE.MathUtils.clamp((t - 0.54) / 0.27, 0, 1);
    const pecShelf = Math.sin(Math.pow(uP, 0.65) * Math.PI);
    const latPlate = smoothstep(0.06, 0.28, absX) * (1 - smoothstep(0.68, 0.94, absX));
    rz += pecFactor * 0.022 * pecShelf * latPlate * frontFactor;
  }

  // 3) Clavicle ridge + Suprasternal notch at top of chest (only subtle on bare body / tight garments)
  if (t > 0.79 && t < 0.91 && frontFactor > 0.25) {
    const clavWave = Math.sin(smoothstep(0.79, 0.91, t) * Math.PI);
    const clavBar = smoothstep(0.16, 0.34, absX) * (1 - smoothstep(0.62, 0.82, absX));
    const notch = 1 - smoothstep(0.0, 0.16, absX);
    rz += (clavBar * 0.0055 - notch * 0.0045) * clavWave * frontFactor * (isGarmentShell ? 0.35 : 1.0);
  }

  // 4) Rectus Abdominis (abs) & External Obliques modulated by muscle & low-to-mid weight
  const defMult = Math.max(0, muscle * (1.05 - weight * 0.55)) * (isGarmentShell ? 0.32 : 1.0);
  if (defMult > 0.04 && t > 0.19 && t < 0.54 && frontFactor > 0.22) {
    const abMask = smoothstep(0.06, 0.16, absX) * (1 - smoothstep(0.32, 0.48, absX));
    const abTiers = 0.65 + 0.35 * Math.sin(((t - 0.19) / 0.35) * Math.PI * 5.0);
    const lineaAlba = (1 - smoothstep(0.0, 0.08, absX)) * 0.0045;
    rz += (abMask * abTiers * 0.009 - lineaAlba) * defMult * frontFactor;

    // External oblique V-contour along lower sides
    const obliqueMask = smoothstep(0.45, 0.72, absX) * (1 - smoothstep(0.84, 0.98, absX));
    const obliqueVert = Math.sin(smoothstep(0.18, 0.46, t) * Math.PI);
    rx += obliqueMask * obliqueVert * defMult * 0.006;
  }

  // 5) Back Musculature: Scapulae (shoulder blades), Spine Furrow & Glute Curve
  if (t > 0.56 && t < 0.84 && backFactor > 0.25) {
    const scapMask = smoothstep(0.18, 0.38, absX) * (1 - smoothstep(0.62, 0.82, absX));
    const scapVert = Math.sin(smoothstep(0.56, 0.84, t) * Math.PI);
    rz += scapMask * scapVert * (0.007 + muscle * 0.007) * backFactor * (isGarmentShell ? 0.5 : 1.0);
  }

  if (t > 0.24 && t < 0.88 && backFactor > 0.55 && absX < 0.26) {
    const furrow = (1 - smoothstep(0.0, 0.24, absX)) * (0.007 + muscle * 0.005);
    rz -= furrow * (isGarmentShell ? 0.3 : 1.0);
  }

  if (t > 0.03 && t < 0.32 && backFactor > 0.15) {
    const gluteLateral = 0.7 + 0.3 * smoothstep(0.08, 0.36, absX);
    const gluteLift =
      (0.022 + (1 - gender) * 0.017 + weight * 0.01 + muscle * 0.006) *
      Math.sin(smoothstep(0.03, 0.32, t) * Math.PI);
    rz += gluteLift * gluteLateral * backFactor;
  } else if (t <= 0.03 && backFactor > 0.15) {
    rz += (0.016 + (1 - gender) * 0.012 + weight * 0.008) * backFactor;
  }

  if (t > 0.84) {
    rz = THREE.MathUtils.lerp(rz, 0.054 + muscle * 0.008, smoothstep(0.84, 1.0, t));
  }

  return { rx, rz, spineS };
}

function buildSculptedTorsoGeometry(
  shoulderW: number,
  chestD: number,
  waistW: number,
  hipW: number,
  gender: number,
  muscle: number,
  weight: number
): THREE.BufferGeometry {
  const radialSegs = 56;
  const heightSegs = 44;
  const height = 0.62;
  const geo = new THREE.CylinderGeometry(1, 1, height, radialSegs, heightSegs, false);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp((y + height / 2) / height, 0, 1);
    const angle = Math.atan2(z, x);
    const prof = evaluateTorsoProfile(
      t,
      angle,
      shoulderW,
      chestD,
      waistW,
      hipW,
      gender,
      muscle,
      weight,
      0,
      false
    );

    const radiusScale = Math.hypot(x, z);
    if (radiusScale > 0.001) {
      pos.setX(i, (x / radiusScale) * prof.rx * radiusScale);
      pos.setZ(i, (z / radiusScale) * prof.rz * radiusScale + prof.spineS);
    }
  }

  geo.translate(0, height / 2 - 0.075, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Evaluates exact torso radial profile (rx, rz, spineS) at normalized height t and azimuth theta.
 * Supports t < 0 for knee/calf-length coats, trenchcoats, and dresses.
 */
function sampleTorsoProfile(
  t: number,
  shoulderW: number,
  chestD: number,
  waistW: number,
  hipW: number,
  gender: number,
  muscle: number,
  weight: number,
  skirtFlare = 0,
  theta = Math.PI / 2
): { rx: number; rz: number; spineS: number } {
  return evaluateTorsoProfile(
    t,
    theta,
    shoulderW,
    chestD,
    waistW,
    hipW,
    gender,
    muscle,
    weight,
    skirtFlare,
    true
  );
}

/**
 * Builds a real 3D double-walled garment shell (coats, jackets, shirts, hoodies, dresses)
 * cleanly offset outside the body mesh with real fabric thickness and optional front opening.
 */
function buildLayeredGarmentTorsoGeometry(opts: {
  tMin: number;
  tMax: number;
  shoulderW: number;
  chestD: number;
  waistW: number;
  hipW: number;
  gender: number;
  muscle: number;
  weight: number;
  ease: number;
  wallThick: number;
  frontOpenRad: number;
  skirtFlare?: number;
  neckScoop?: number;
}): THREE.BufferGeometry {
  const {
    tMin,
    tMax,
    shoulderW,
    chestD,
    waistW,
    hipW,
    gender,
    muscle,
    weight,
    ease,
    wallThick,
    frontOpenRad,
    skirtFlare = 0,
    neckScoop = 0.035,
  } = opts;

  const torsoHeight = 0.62;
  const tToY = (t: number) => t * torsoHeight - 0.075;
  const rSegs = 36;
  const hSegs = Math.max(16, Math.round((tMax - tMin) * 28));
  const halfGap = Math.max(0, Math.min(0.62, frontOpenRad * 0.5));
  const thetaStart = Math.PI / 2 + halfGap;
  const thetaSpan = Math.PI * 2 - halfGap * 2;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushShell = (radialOffset: number, flipWinding: boolean) => {
    const baseVertex = positions.length / 3;
    for (let iy = 0; iy <= hSegs; iy++) {
      const v = iy / hSegs;
      const t = THREE.MathUtils.lerp(tMin, tMax, v);
      const baseY = tToY(t);

      for (let ix = 0; ix <= rSegs; ix++) {
        const u = ix / rSegs;
        const theta = thetaStart + u * thetaSpan;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        const prof = sampleTorsoProfile(
          t,
          shoulderW,
          chestD,
          waistW,
          hipW,
          gender,
          muscle,
          weight,
          skirtFlare,
          theta
        );
        const rx = prof.rx + radialOffset;
        const rz = prof.rz + radialOffset * 0.95;

        // Front chest opening & neckline dip (+Z is sinT > 0)
        const frontness = Math.max(0, sinT);
        const topWeight = Math.pow(v, 3.2);
        const scoop = frontness * neckScoop * topWeight;
        // Slight realistic lower chest drape along coat front edges
        const edgeFlare = halfGap > 0.03 && (ix === 0 || ix === rSegs) ? 0.004 : 0;

        positions.push(cosT * (rx + edgeFlare), baseY - scoop, sinT * (rz + edgeFlare) + prof.spineS);
        uvs.push(u, v);
      }
    }

    const stride = rSegs + 1;
    for (let iy = 0; iy < hSegs; iy++) {
      for (let ix = 0; ix < rSegs; ix++) {
        const a = baseVertex + iy * stride + ix;
        const b = baseVertex + iy * stride + (ix + 1);
        const c = baseVertex + (iy + 1) * stride + (ix + 1);
        const d = baseVertex + (iy + 1) * stride + ix;
        if (flipWinding) {
          indices.push(a, b, d, b, c, d);
        } else {
          indices.push(a, d, b, b, d, c);
        }
      }
    }
    return baseVertex;
  };

  const outerBase = pushShell(ease + wallThick, false);
  const innerBase = pushShell(ease, true);
  const stride = rSegs + 1;

  // Cap top & bottom hems so garment has real fabric thickness
  for (let ix = 0; ix < rSegs; ix++) {
    // Bottom rim (iy = 0)
    const oa = outerBase + ix;
    const ob = outerBase + ix + 1;
    const ia = innerBase + ix;
    const ib = innerBase + ix + 1;
    indices.push(oa, ob, ib, oa, ib, ia);

    // Top collar rim (iy = hSegs)
    const topOff = hSegs * stride;
    const toa = outerBase + topOff + ix;
    const tob = outerBase + topOff + ix + 1;
    const tia = innerBase + topOff + ix;
    const tib = innerBase + topOff + ix + 1;
    indices.push(toa, tib, tob, toa, tia, tib);
  }

  // Cap left & right vertical front placket edges when open in front
  if (halfGap > 0.005) {
    for (let iy = 0; iy < hSegs; iy++) {
      // Edge ix = 0
      const o0 = outerBase + iy * stride;
      const o1 = outerBase + (iy + 1) * stride;
      const i0 = innerBase + iy * stride;
      const i1 = innerBase + (iy + 1) * stride;
      indices.push(o0, i0, i1, o0, i1, o1);

      // Edge ix = rSegs
      const oR0 = outerBase + iy * stride + rSegs;
      const oR1 = outerBase + (iy + 1) * stride + rSegs;
      const iR0 = innerBase + iy * stride + rSegs;
      const iR1 = innerBase + (iy + 1) * stride + rSegs;
      indices.push(oR0, iR1, iR0, oR0, oR1, iR1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shared directional anatomical cross-section for limbs (deltoid, biceps/triceps,
 * brachioradialis/wrist, quadriceps/patella, and calf gastrocnemius/ankle).
 * Used identically by both skin meshes and garment sleeves/pant-legs so muscle
 * bulges never poke through clothing at any muscle or fit setting.
 */
function evaluateLimbProfile(
  v: number,
  angle: number,
  topR: number,
  midR: number,
  botR: number,
  role: 'upperArm' | 'forearm' | 'thigh' | 'calf',
  muscle: number,
  side: number
): { rx: number; rz: number } {
  const smoothstep = (e0: number, e1: number, x: number) => {
    const k = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
    return k * k * (3 - 2 * k);
  };

  const front = Math.max(0, Math.sin(angle));
  const back = Math.max(0, -Math.sin(angle));
  const outer = Math.max(0, Math.cos(angle) * side);

  let rBase = topR;
  if (v < 0.08) {
    rBase = topR * THREE.MathUtils.lerp(0.84, 1.04, smoothstep(0, 0.08, v));
  } else if (v < 0.48) {
    rBase = THREE.MathUtils.lerp(topR * 1.04, midR, smoothstep(0.08, 0.48, v));
  } else {
    rBase = THREE.MathUtils.lerp(midR, botR, smoothstep(0.48, 1.0, v));
  }

  let rx = rBase;
  let rz = rBase;

  if (role === 'upperArm') {
    const delt = Math.sin(smoothstep(0.02, 0.34, v) * Math.PI);
    rx += outer * delt * (0.008 + muscle * 0.01);
    rz += delt * (0.004 + muscle * 0.005);

    const bi = Math.sin(smoothstep(0.28, 0.78, v) * Math.PI);
    rz += front * bi * (0.004 + muscle * 0.008);
    rz += back * bi * (0.003 + muscle * 0.007);
    const elbowFlat = smoothstep(0.82, 1.0, v);
    rx *= THREE.MathUtils.lerp(1.0, 0.96, elbowFlat);
    rz *= THREE.MathUtils.lerp(1.0, 0.86, elbowFlat);
  } else if (role === 'forearm') {
    const brach = Math.sin(smoothstep(0.06, 0.46, v) * Math.PI);
    rx += outer * brach * (0.004 + muscle * 0.006);
    rz += front * brach * (0.003 + muscle * 0.005);
    const wristOval = smoothstep(0.7, 1.0, v);
    rx *= THREE.MathUtils.lerp(1.0, 0.84, wristOval);
    rz *= THREE.MathUtils.lerp(1.0, 1.08, wristOval);
  } else if (role === 'thigh') {
    const quad = Math.sin(smoothstep(0.14, 0.76, v) * Math.PI);
    rz += front * quad * (0.007 + muscle * 0.011);
    rx += outer * quad * (0.005 + muscle * 0.008);
    const knee = Math.sin(smoothstep(0.8, 0.98, v) * Math.PI);
    rz += front * knee * 0.005 - back * knee * 0.004;
  } else if (role === 'calf') {
    const calfBulge = Math.sin(smoothstep(0.12, 0.56, v) * Math.PI);
    rz += back * calfBulge * (0.009 + muscle * 0.012);
    rx += calfBulge * (0.003 + muscle * 0.005);
    const ankle = smoothstep(0.72, 1.0, v);
    rx *= THREE.MathUtils.lerp(1.0, 0.88, ankle);
    rz *= THREE.MathUtils.lerp(1.0, 1.06, ankle);
  }

  return { rx, rz };
}

/**
 * Builds a real 3D double-walled fabric sleeve or pant-leg shell with hem thickness
 * conformed directly over the underlying sculpted limb profile at exact physical Y.
 */
function buildGarmentSleeveGeometry(opts: {
  topR: number;
  midR: number;
  botR: number;
  limbLength: number;
  garmentLength: number;
  role: 'upperArm' | 'forearm' | 'thigh' | 'calf';
  muscle: number;
  side: number;
  ease: number;
  hemFlare?: number;
  wallThick?: number;
  extraTop?: number;
  extraBot?: number;
}): THREE.BufferGeometry {
  const {
    topR,
    midR,
    botR,
    limbLength,
    garmentLength,
    role,
    muscle,
    side,
    ease,
    hemFlare = 0,
    wallThick = 0.005,
    extraTop = 0,
    extraBot = 0,
  } = opts;

  const radialSegs = 28;
  const heightSegs = 22;
  const topY = 0.008;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushShell = (radialOffset: number, flipWinding: boolean) => {
    const baseVertex = positions.length / 3;
    for (let iy = 0; iy <= heightSegs; iy++) {
      const vGarment = iy / heightSegs;
      const y = THREE.MathUtils.lerp(topY, -garmentLength, vGarment);
      const vLimb = THREE.MathUtils.clamp(-y / limbLength, 0, 1);
      const drapeExtra =
        hemFlare * Math.pow(vGarment, 2.2) +
        THREE.MathUtils.lerp(extraTop, extraBot, Math.pow(vGarment, 1.15));

      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs;
        const theta = u * Math.PI * 2;
        const prof = evaluateLimbProfile(vLimb, theta, topR, midR, botR, role, muscle, side);
        const rx = Math.max(0.008, prof.rx + radialOffset + drapeExtra);
        const rz = Math.max(0.008, prof.rz + radialOffset + drapeExtra);

        positions.push(Math.cos(theta) * rx, y, Math.sin(theta) * rz);
        uvs.push(u, vGarment);
      }
    }

    const stride = radialSegs + 1;
    for (let iy = 0; iy < heightSegs; iy++) {
      for (let ix = 0; ix < radialSegs; ix++) {
        const a = baseVertex + iy * stride + ix;
        const b = baseVertex + iy * stride + (ix + 1);
        const c = baseVertex + (iy + 1) * stride + (ix + 1);
        const d = baseVertex + (iy + 1) * stride + ix;
        if (flipWinding) {
          indices.push(a, d, b, b, d, c);
        } else {
          indices.push(a, b, d, b, c, d);
        }
      }
    }
    return baseVertex;
  };

  const outerBase = pushShell(ease + wallThick, false);
  const innerBase = pushShell(Math.max(0.004, ease * 0.58), true);
  const stride = radialSegs + 1;

  for (let ix = 0; ix < radialSegs; ix++) {
    // Top rim (iy = 0, +Y normal)
    const oa = outerBase + ix;
    const ob = outerBase + ix + 1;
    const ia = innerBase + ix;
    const ib = innerBase + ix + 1;
    indices.push(oa, ia, ib, oa, ib, ob);

    // Bottom hem rim (iy = heightSegs, -Y normal)
    const botOff = heightSegs * stride;
    const boa = outerBase + botOff + ix;
    const bob = outerBase + botOff + ix + 1;
    const bia = innerBase + botOff + ix;
    const bib = innerBase + botOff + ix + 1;
    indices.push(boa, bob, bib, boa, bib, bia);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function displaceHeadVertex(
  x0: number,
  y0: number,
  z0: number,
  gender: number,
  age: number,
  weight: number,
  faceWidth = 0.5,
  jawStrength = 0.5,
  noseSize = 0.5
): { x: number; y: number; z: number } {
  const gaussian = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number) =>
    Math.exp(-((dx * dx) / (sx * sx) + (dy * dy) / (sy * sy) + (dz * dz) / (sz * sz)));

  const noseMult = 0.68 + noseSize * 0.64;
  let x = x0;
  let y = y0;
  let z = z0;

  y *= 1.16;
  z *= 1.03;
  x *= 0.85 + faceWidth * 0.14 + weight * 0.04;

  if (y > 0.025 && Math.abs(x) > 0.065) {
    x *= 0.96;
  }

  if (y < -0.005) {
    const jawT = Math.min(1, (-y - 0.005) / 0.115);
    const jawWidth = 0.56 + jawStrength * 0.24 + gender * 0.08 + weight * 0.04;
    x *= THREE.MathUtils.lerp(1, jawWidth, Math.pow(jawT, 0.88));
    const jawCorner = gaussian(Math.abs(x) - 0.052, y + 0.056, z - 0.015, 0.018, 0.02, 0.042);
    x += Math.sign(x) * jawCorner * (0.003 + jawStrength * 0.0055 + gender * 0.002);
    if (z > 0) {
      z *= THREE.MathUtils.lerp(1, 0.92, jawT);
    } else {
      z *= THREE.MathUtils.lerp(1, 0.62, jawT);
    }
  }

  if (z > 0.02) {
    const leftSocket = gaussian(x + 0.034, y - 0.012, z - 0.088, 0.022, 0.017, 0.042);
    const rightSocket = gaussian(x - 0.034, y - 0.012, z - 0.088, 0.022, 0.017, 0.042);
    z -= (leftSocket + rightSocket) * 0.0155;

    const browArch =
      gaussian(x + 0.032, y - 0.034, z - 0.092, 0.028, 0.0115, 0.04) +
      gaussian(x - 0.032, y - 0.034, z - 0.092, 0.028, 0.0115, 0.04);
    z += browArch * (0.0075 + gender * 0.0035);

    const noseBridge = gaussian(x, y - 0.002, z - 0.098, 0.0095, 0.026, 0.045);
    const noseTip = gaussian(x, y + 0.019, z - 0.102, 0.012, 0.0105, 0.045);
    const nostrilL = gaussian(x + 0.011, y + 0.021, z - 0.096, 0.008, 0.008, 0.04);
    const nostrilR = gaussian(x - 0.011, y + 0.021, z - 0.096, 0.008, 0.008, 0.04);
    z += (noseBridge * 0.0135 + noseTip * 0.0195 + (nostrilL + nostrilR) * 0.006) * noseMult;

    const cheekL = gaussian(x + 0.048, y + 0.012, z - 0.079, 0.023, 0.017, 0.044);
    const cheekR = gaussian(x - 0.048, y + 0.012, z - 0.079, 0.023, 0.017, 0.044);
    const cheekBoneBoost = 0.0095 + jawStrength * 0.0025 + (1 - age) * 0.002 + weight * 0.0025;
    z += (cheekL + cheekR) * cheekBoneBoost;
    x += Math.sign(x) * (cheekL + cheekR) * 0.0045;

    const hollowL = gaussian(x + 0.045, y + 0.036, z - 0.074, 0.018, 0.015, 0.04);
    const hollowR = gaussian(x - 0.045, y + 0.036, z - 0.074, 0.018, 0.015, 0.04);
    const hollowDepth = Math.max(0, (1 - weight * 0.85) * (0.0038 + jawStrength * 0.002));
    x -= Math.sign(x) * (hollowL + hollowR) * hollowDepth;
    z -= (hollowL + hollowR) * hollowDepth * 0.65;

    // Anatomical philtrum groove + defined upper/lower lip mound + mentolabial chin crease
    const philtrum = gaussian(x, y + 0.031, z - 0.096, 0.0045, 0.0065, 0.035);
    const upperLip = gaussian(x, y + 0.04, z - 0.094, 0.021, 0.0058, 0.04);
    const lowerLip = gaussian(x, y + 0.0505, z - 0.091, 0.018, 0.0068, 0.04);
    const mouthCrease = gaussian(x, y + 0.045, z - 0.093, 0.023, 0.0024, 0.04);
    const mentolabialDip = gaussian(x, y + 0.062, z - 0.088, 0.02, 0.006, 0.04);
    z += upperLip * 0.0072 + lowerLip * 0.0068 - mouthCrease * 0.0055 - philtrum * 0.0025 - mentolabialDip * 0.0045;

    const chin = gaussian(x, y + 0.088, z - 0.07, 0.02, 0.015, 0.045);
    z += chin * (0.009 + jawStrength * 0.0085);
  }

  return { x, y, z };
}

/**
 * Evaluates exact front-face surface Z at desired final coordinates (targetX, targetY)
 * so 3D lips, mouth parting line, and facial ink creases sit 100% flush on skin.
 */
function evaluateFrontHeadZ(
  targetX: number,
  targetY: number,
  gender: number,
  age: number,
  weight: number,
  faceWidth = 0.5,
  jawStrength = 0.5,
  noseSize = 0.5
): number {
  const xScale = 0.85 + faceWidth * 0.14 + weight * 0.04;
  const x0 = THREE.MathUtils.clamp(targetX / xScale, -0.095, 0.095);
  const y0 = THREE.MathUtils.clamp(targetY / 1.16, -0.1, 0.1);
  const r2 = 0.106 * 0.106 - x0 * x0 - y0 * y0;
  const z0 = Math.sqrt(Math.max(0.0004, r2));
  return displaceHeadVertex(x0, y0, z0, gender, age, weight, faceWidth, jawStrength, noseSize).z;
}

function buildSculptedHeadGeometry(
  gender: number,
  age: number,
  weight: number,
  faceWidth = 0.5,
  jawStrength = 0.5,
  noseSize = 0.5
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.106, 56, 44);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const out = displaceHeadVertex(
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      gender,
      age,
      weight,
      faceWidth,
      jawStrength,
      noseSize
    );
    pos.setXYZ(i, out.x, out.y, out.z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Non-circular sculpted anatomical limb geometry with directional muscle landmarks:
 * deltoid cap, biceps/triceps, brachioradialis/elliptical wrist, quads/patella/calf.
 */
function buildSculptedLimbGeometry(
  topR: number,
  midR: number,
  botR: number,
  length: number,
  role: 'upperArm' | 'forearm' | 'thigh' | 'calf' = 'upperArm',
  muscle = 0.5,
  side = 1
): THREE.BufferGeometry {
  const radialSegs = 28;
  const heightSegs = 24;
  const geo = new THREE.CylinderGeometry(1, 1, length, radialSegs, heightSegs, false);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const v = THREE.MathUtils.clamp((length / 2 - y) / length, 0, 1);
    const angle = Math.atan2(z, x);
    const { rx, rz } = evaluateLimbProfile(v, angle, topR, midR, botR, role, muscle, side);

    const rScale = Math.hypot(x, z);
    if (rScale > 0.001) {
      pos.setX(i, (x / rScale) * rx * rScale);
      pos.setZ(i, (z / rScale) * rz * rScale);
    }
  }

  geo.translate(0, -length / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted anatomical hand with trapezoidal palm, knuckle ridge,
 * 4 visibly separated splayed articulated fingers, and opposable thumb.
 */
function buildOrganicHandGroup(
  side: number,
  skinMat: THREE.Material,
  limbScale: number,
  fingerOutlineMat: THREE.Material | null = null
): THREE.Group {
  const hand = new THREE.Group();
  const s = 0.98 + (limbScale - 1) * 0.42;

  const palmShape = new THREE.Shape();
  palmShape.moveTo(-0.025 * s, 0.0);
  palmShape.lineTo(0.025 * s, 0.0);
  palmShape.lineTo(0.032 * s, -0.068 * s);
  palmShape.lineTo(-0.03 * s, -0.068 * s);
  palmShape.closePath();

  const palmGeo = new THREE.ExtrudeGeometry(palmShape, {
    depth: 0.014 * s,
    bevelEnabled: true,
    bevelSize: 0.0055 * s,
    bevelThickness: 0.006 * s,
    bevelSegments: 3,
  });
  palmGeo.rotateY(Math.PI / 2);
  palmGeo.translate(-0.007 * s, 0, 0);
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.name = side === -1 ? 'Body_HandPalm_L' : 'Body_HandPalm_R';
  palm.castShadow = true;
  hand.add(palm);
  if (fingerOutlineMat) addOutlineClone(palm, fingerOutlineMat);

  const fingerSpecs = [
    { zOff: 0.024, len: 0.064, rad: 0.0082, curl: 0.014, splayZ: 0.005 },
    { zOff: 0.008, len: 0.072, rad: 0.0085, curl: 0.019, splayZ: 0.001 },
    { zOff: -0.008, len: 0.066, rad: 0.008, curl: 0.024, splayZ: -0.003 },
    { zOff: -0.024, len: 0.052, rad: 0.0071, curl: 0.029, splayZ: -0.008 },
  ];

  for (let idx = 0; idx < fingerSpecs.length; idx++) {
    const f = fingerSpecs[idx];
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(f.rad * 1.15 * s, 10, 8), skinMat);
    knuckle.position.set(0, -0.067 * s, f.zOff * s);
    hand.add(knuckle);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.066 * s, f.zOff * s),
      new THREE.Vector3(-side * (f.curl * 0.42) * s, (-0.066 - f.len * 0.46) * s, (f.zOff + f.splayZ * 0.5) * s),
      new THREE.Vector3(-side * f.curl * s, (-0.066 - f.len) * s, (f.zOff + f.splayZ) * s),
    ]);
    const fingerGeo = buildTaperedSweepGeometry(
      curve,
      (t) => {
        const jointBump = Math.exp(-Math.pow((t - 0.45) / 0.14, 2)) * 0.08;
        return f.rad * s * (1 - t * 0.34 + jointBump);
      },
      1.0,
      9,
      8
    );
    const finger = new THREE.Mesh(fingerGeo, skinMat);
    finger.name = `${side === -1 ? 'Body_Finger_L' : 'Body_Finger_R'}_${idx}`;
    finger.castShadow = true;
    hand.add(finger);
    if (fingerOutlineMat) addOutlineClone(finger, fingerOutlineMat);
  }

  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.014 * s, 12, 10), skinMat);
  thenar.scale.set(0.85, 1.4, 0.9);
  thenar.position.set(-side * 0.005 * s, -0.032 * s, 0.025 * s);
  hand.add(thenar);

  const thumbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-side * 0.005 * s, -0.026 * s, 0.028 * s),
    new THREE.Vector3(-side * 0.016 * s, -0.052 * s, 0.048 * s),
    new THREE.Vector3(-side * 0.02 * s, -0.075 * s, 0.056 * s),
  ]);
  const thumbGeo = buildTaperedSweepGeometry(
    thumbCurve,
    (t) => 0.0092 * s * (1 - t * 0.28),
    1.0,
    8,
    8
  );
  const thumb = new THREE.Mesh(thumbGeo, skinMat);
  thumb.name = side === -1 ? 'Body_Thumb_L' : 'Body_Thumb_R';
  thumb.castShadow = true;
  hand.add(thumb);
  if (fingerOutlineMat) addOutlineClone(thumb, fingerOutlineMat);

  return hand;
}

/**
 * Anatomical rounded-toe shoe/boot footprint extruded cleanly with smooth bevels.
 */
function buildOrganicFootwear(
  side: number,
  shoesMat: THREE.Material,
  soleMat: THREE.Material,
  accentMat: THREE.Material,
  isBoot: boolean,
  isBarefoot: boolean,
  limbScale: number
): { group: THREE.Group; outlineMesh: THREE.Mesh } {
  const foot = new THREE.Group();

  // NOTE: ExtrudeGeometry extrudes along +Z, and rotateX(-PI/2) maps:
  //   x' = x, y' = z (extrusion goes UP), z' = -y (so negative Y maps to +Z FORWARD!)
  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.034 * side, 0.052);
  soleShape.bezierCurveTo(-0.042 * side, -0.02, -0.048 * side, -0.095, -0.032 * side, -0.148);
  soleShape.bezierCurveTo(-0.012 * side, -0.172, 0.022 * side, -0.17, 0.038 * side, -0.144);
  soleShape.bezierCurveTo(0.05 * side, -0.098, 0.042 * side, -0.015, 0.035 * side, 0.052);
  soleShape.bezierCurveTo(0.024 * side, 0.074, -0.024 * side, 0.074, -0.034 * side, 0.052);

  if (!isBarefoot) {
    const soleGeo = new THREE.ExtrudeGeometry(soleShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelSize: 0.005,
      bevelThickness: 0.005,
      bevelSegments: 3,
      curveSegments: 16,
    });
    soleGeo.rotateX(-Math.PI / 2);
    const sole = new THREE.Mesh(soleGeo, soleMat);
    sole.position.set(0, -0.432, 0);
    sole.castShadow = true;
    foot.add(sole);
  }

  // Sculpted rounded shoe upper / foot vamp pointing forward (+Z)
  const upperGeo = new THREE.ExtrudeGeometry(soleShape, {
    depth: isBarefoot ? 0.028 : 0.042,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.014,
    bevelSegments: 4,
    curveSegments: 16,
  });
  upperGeo.rotateX(-Math.PI / 2);
  const vamp = new THREE.Mesh(upperGeo, shoesMat);
  vamp.scale.set(0.92, 1, 0.94);
  vamp.position.set(0, isBarefoot ? -0.432 : -0.415, 0.002);
  vamp.castShadow = true;
  foot.add(vamp);

  // Sculpted ankle collar / boot shaft spanning lower shin smoothly into boot vamp
  if (isBoot) {
    const cuffGeo = new THREE.CylinderGeometry(0.056 * limbScale, 0.048 * limbScale, 0.165, 22);
    const cuff = new THREE.Mesh(cuffGeo, shoesMat);
    cuff.position.set(0, -0.305, 0);
    cuff.castShadow = true;
    foot.add(cuff);

    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.05 * limbScale, 0.0055, 8, 20),
      accentMat
    );
    strap.rotation.x = Math.PI / 2;
    strap.position.set(0, -0.345, 0);
    foot.add(strap);
  } else if (!isBarefoot) {
    const tongueGeo = new THREE.SphereGeometry(0.036, 14, 12);
    tongueGeo.scale(1.0, 0.72, 1.35);
    const tongue = new THREE.Mesh(tongueGeo, shoesMat);
    tongue.position.set(0, -0.372, 0.035);
    foot.add(tongue);
  }

  return { group: foot, outlineMesh: vamp };
}

function buildMakeHumanRig(
  phenotype: PhenotypeConfig,
  hints: Visual3DHints,
  shadingMode: ShadingMode,
  maxAnisotropy: number
): THREE.Group {
  const root = new THREE.Group();
  const isNoir = shadingMode === 'noir_toon';
  const isClay = shadingMode === 'clay';
  const isWire = shadingMode === 'wireframe';

  const outlineMat = isNoir ? createOutlineMaterial(0.0032) : null;
  const handOutlineMat = isNoir ? createOutlineMaterial(0.0011) : null;
  const outlineTargets: THREE.Mesh[] = [];

  const makeMat = (
    color: string,
    opts: {
      kind?: 'skin' | 'cloth' | 'hair' | 'leather' | 'metal' | 'eye';
      roughness?: number;
      metalness?: number;
      secondaryColor?: string;
      pattern?: 'solid' | 'gradient' | 'striped' | 'paneled';
    } = {}
  ): THREE.Material => {
    const baseHex = isClay ? '#9FA8B4' : color;
    let map: THREE.CanvasTexture | null = null;
    if (!isClay && !isWire) {
      // Skin is strictly a clean uniform single-color layer (no blotches or clothing color bleed)
      if (opts.kind === 'cloth' || opts.kind === 'leather' || opts.kind === 'metal')
        map = createPainterlyClothTexture(
          baseHex,
          opts.secondaryColor || baseHex,
          opts.pattern || 'solid',
          opts.kind === 'metal'
        );
      else if (opts.kind === 'hair') map = createPainterlyHairTexture(baseHex);
      if (map) map.anisotropy = maxAnisotropy;
    }

    if (isNoir) {
      return createWolfNoirMaterial({
        color: baseHex,
        map,
        kind: opts.kind,
        roughness: opts.roughness,
        metalness: opts.metalness,
      });
    }

    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(map ? '#ffffff' : baseHex),
      map: map ?? undefined,
      roughness: isClay ? 0.72 : (opts.roughness ?? 0.86),
      metalness: isClay ? 0.02 : (opts.metalness ?? 0.02),
      clearcoat: opts.kind === 'eye' ? 0.95 : 0,
      wireframe: isWire,
    });
  };

  const skinMat = makeMat(phenotype.skinColor, { kind: 'skin', roughness: 0.82, metalness: 0.0 });
  const hairMat = makeMat(phenotype.hairColor, { kind: 'hair', roughness: 0.68, metalness: 0.04 });
  const lashMat = makeMat('#11131B', { roughness: 0.5 });
  const inkLineMat = new THREE.MeshBasicMaterial({ color: '#14131D', wireframe: isWire });
  const eyelidMat = makeMat(shadeHex(phenotype.skinColor, -0.22), { kind: 'skin', roughness: 0.78 });

  // Natural anatomical vermilion lip tone (clearly visible without resembling facial hair)
  const lipColor = new THREE.Color(shadeHex(phenotype.skinColor, -0.18));
  lipColor.lerp(new THREE.Color('#AD5C57'), phenotype.gender < 0.45 ? 0.36 : 0.24);
  const lipMat = makeMat(`#${lipColor.getHexString()}`, { kind: 'skin', roughness: 0.52 });

  const scleraMat = new THREE.MeshStandardMaterial({
    color: isClay ? '#B8C0CC' : '#F4F6FA',
    emissive: isClay ? '#000000' : '#DCE4F0',
    emissiveIntensity: 0.35,
    roughness: 0.3,
    metalness: 0.0,
    wireframe: isWire,
  });
  const limbalMat = new THREE.MeshStandardMaterial({
    color: isClay ? '#64748B' : shadeHex(phenotype.eyeColor, -0.58),
    roughness: 0.25,
    wireframe: isWire,
  });
  const irisTex = !isClay && !isWire ? createComicIrisTexture(phenotype.eyeColor) : null;
  const irisMat = new THREE.MeshStandardMaterial({
    color: isClay ? '#94A3B8' : irisTex ? '#FFFFFF' : phenotype.eyeColor,
    map: irisTex ?? undefined,
    emissive: isClay ? '#000000' : phenotype.eyeColor,
    emissiveIntensity: 0.18,
    roughness: 0.22,
    wireframe: isWire,
  });
  const pupilMat = new THREE.MeshBasicMaterial({
    color: '#0A0D14',
    wireframe: isWire,
  });
  const catchlightMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    wireframe: isWire,
  });

  const topMat = makeMat(phenotype.topColor, {
    kind: hints.topStyle === 'armor' ? 'metal' : hints.topStyle === 'jacket' ? 'leather' : 'cloth',
    roughness: hints.topStyle === 'armor' ? 0.36 : hints.topStyle === 'jacket' ? 0.58 : 0.88,
    metalness: hints.topStyle === 'armor' ? 0.74 : 0.03,
    secondaryColor: phenotype.topSecondaryColor || phenotype.accentColor,
    pattern: hints.topPattern || 'solid',
  });
  const innerShirtMat = makeMat(phenotype.topSecondaryColor || '#CBD5E1', {
    kind: 'cloth',
    roughness: 0.9,
    metalness: 0.02,
  });
  const coatLiningMat = makeMat(shadeHex(phenotype.topColor, -0.35), {
    kind: 'cloth',
    roughness: 0.92,
  });
  const bottomMat = makeMat(phenotype.bottomColor, { kind: 'cloth', roughness: 0.9, metalness: 0.02 });
  const shoesMat = makeMat(phenotype.shoesColor, { kind: 'leather', roughness: 0.54, metalness: 0.1 });
  const accentMat = makeMat(phenotype.accentColor, { kind: 'metal', roughness: 0.42, metalness: 0.38 });
  const fabricAccentMat = makeMat(phenotype.accentColor, { kind: 'cloth', roughness: 0.86, metalness: 0.04 });

  // Organic Semi-Realistic proportions (~7.5-7.8 heads tall, MakeHuman solid anatomy)
  const g = phenotype.gender;
  const m = phenotype.muscle;
  const w = phenotype.weight;
  const hScale = 0.91 + phenotype.height * 0.19;
  const shoulderW = 0.158 + g * 0.044 + m * 0.026 + w * 0.01;
  const chestD = 0.096 + m * 0.02 + w * 0.022;
  const waistW = 0.098 + g * 0.016 + w * 0.034 - (1 - g) * 0.014;
  const hipW = 0.132 + (1 - g) * 0.03 + w * 0.028;
  const limbScale = 0.9 + m * 0.2 + w * 0.2;
  const garmentFit = phenotype.garmentFit ?? 0.5;
  const coatOpenness = phenotype.coatOpenness ?? 0.65;
  const fitEase = 0.004 + garmentFit * 0.014;

  const charGroup = new THREE.Group();
  charGroup.name = 'UUH_MakeHuman_Character';
  charGroup.scale.set(1, hScale, 1);

  const isSitting = hints.pose === 'sitting';
  const hipBaseY = isSitting ? 0.56 : 0.93;

  // 1) Complete Uniform-Skin Anatomical Base Body (separate from all clothing layers)
  const torsoGeo = buildSculptedTorsoGeometry(shoulderW, chestD, waistW, hipW, g, m, w);
  const bodyTorso = new THREE.Mesh(torsoGeo, skinMat);
  bodyTorso.name = 'Body_Torso';
  bodyTorso.position.set(0, hipBaseY, 0);
  bodyTorso.castShadow = true;
  bodyTorso.receiveShadow = true;
  charGroup.add(bodyTorso);
  outlineTargets.push(bodyTorso);

  // Compact anatomical pelvis cap tucked strictly inside Body_Torso and clothing shells
  const skinPelvisGeo = new THREE.SphereGeometry(1, 20, 14);
  skinPelvisGeo.scale(hipW * 0.72, 0.048, chestD * 0.52);
  const skinPelvis = new THREE.Mesh(skinPelvisGeo, skinMat);
  skinPelvis.name = 'Body_Pelvis';
  skinPelvis.position.set(0, hipBaseY - 0.052, -0.002);
  charGroup.add(skinPelvis);

  // Separate 3D Trousers/Skirt hip-waist garment layer wrapped cleanly outside sculpted glutes up to belt
  const pelvisGarmentMat = hints.bottomStyle === 'dress_long' ? topMat : bottomMat;
  const pelvisWrapGeo = buildLayeredGarmentTorsoGeometry({
    tMin: -0.055,
    tMax: 0.258,
    shoulderW,
    chestD,
    waistW,
    hipW,
    gender: g,
    muscle: m,
    weight: w,
    ease: 0.011 + fitEase * 0.72,
    wallThick: 0.006,
    frontOpenRad: 0,
    skirtFlare: 0,
    neckScoop: 0,
  });
  const bodyPelvis = new THREE.Mesh(pelvisWrapGeo, pelvisGarmentMat);
  bodyPelvis.name = 'Garment_WaistPelvis';
  bodyPelvis.position.set(0, hipBaseY, 0);
  bodyPelvis.castShadow = true;
  bodyPelvis.receiveShadow = true;
  charGroup.add(bodyPelvis);
  outlineTargets.push(bodyPelvis);

  const crotchBridgeGeo = new THREE.SphereGeometry(1, 22, 16);
  crotchBridgeGeo.scale(
    hipW * 0.94,
    0.088,
    chestD * 0.84 + (1 - g) * 0.014 + w * 0.018
  );
  const crotchBridge = new THREE.Mesh(crotchBridgeGeo, pelvisGarmentMat);
  crotchBridge.name = 'Garment_CrotchBridge';
  crotchBridge.position.set(0, hipBaseY - 0.046, -0.012);
  charGroup.add(crotchBridge);

  // 2) Real 3D Layered Upper Clothing (Inner Shirt + Outerwear Coat / Jacket / Suit / Hoodie / Armor)
  const hasOuterwear =
    hints.topStyle === 'coat' ||
    hints.topStyle === 'jacket' ||
    hints.topStyle === 'suit' ||
    hints.topStyle === 'armor';

  // Inner base top shell (worn under coat/jacket/suit, or serves as primary garment for shirt/tshirt/hoodie/tank/dress)
  const innerTopMat = hasOuterwear && hints.topStyle !== 'armor' ? innerShirtMat : topMat;
  const isUntuckedHoodie = hints.topStyle === 'hoodie';
  const innerTopTMin = hints.topStyle === 'dress' ? -0.42 : isUntuckedHoodie ? 0.13 : 0.235;
  const innerTopTMax = hints.topStyle === 'tank' ? 0.85 : 0.94;
  const innerTopGeo = buildLayeredGarmentTorsoGeometry({
    tMin: innerTopTMin,
    tMax: innerTopTMax,
    shoulderW,
    chestD,
    waistW,
    hipW,
    gender: g,
    muscle: m,
    weight: w,
    ease: isUntuckedHoodie ? 0.014 + fitEase * 0.82 : 0.007 + fitEase * 0.52,
    wallThick: 0.005,
    frontOpenRad: 0,
    skirtFlare: hints.topStyle === 'dress' ? 0.65 : 0,
    neckScoop: hints.topStyle === 'shirt' || hints.topStyle === 'suit' ? 0.055 : 0.032,
  });
  const innerTopMesh = new THREE.Mesh(innerTopGeo, innerTopMat);
  innerTopMesh.name = hasOuterwear ? 'Garment_InnerShirt' : 'Garment_Top';
  innerTopMesh.position.set(0, hipBaseY, 0);
  innerTopMesh.castShadow = true;
  innerTopMesh.receiveShadow = true;
  charGroup.add(innerTopMesh);
  if (!hasOuterwear) outlineTargets.push(innerTopMesh);

  // Crisp inner shirt collar when wearing shirt, suit, coat, or jacket
  if (
    hints.topStyle === 'shirt' ||
    hints.topStyle === 'coat' ||
    hints.topStyle === 'jacket' ||
    hints.topStyle === 'suit'
  ) {
    const shirtCollarMat = hints.topStyle === 'shirt' ? topMat : innerShirtMat;
    const shirtCollarGeo = new THREE.CylinderGeometry(0.058, 0.068, 0.042, 24, 1, true, Math.PI * 0.72, Math.PI * 1.56);
    const shirtCollar = new THREE.Mesh(shirtCollarGeo, shirtCollarMat);
    shirtCollar.name = 'Garment_ShirtCollar';
    shirtCollar.material.side = THREE.DoubleSide;
    shirtCollar.position.set(0, hipBaseY + 0.51, 0.002);
    charGroup.add(shirtCollar);
  }

  // Outerwear Layer (Structured Trenchcoat, Jacket, Suit Blazer, or Armor)
  if (hints.topStyle === 'coat' || hints.topStyle === 'jacket' || hints.topStyle === 'suit') {
    const isCoat = hints.topStyle === 'coat';
    const isSuit = hints.topStyle === 'suit';
    const outerEase = isCoat ? 0.017 + fitEase * 1.15 : 0.014 + fitEase * 0.85;
    const openAngle =
      isSuit
        ? 0.36 + coatOpenness * 0.45
        : coatOpenness < 0.15
          ? 0.03
          : 0.22 + coatOpenness * 0.62;

    const outerGeo = buildLayeredGarmentTorsoGeometry({
      tMin: isCoat ? -0.78 : isSuit ? 0.0 : 0.07,
      tMax: 0.945,
      shoulderW,
      chestD,
      waistW,
      hipW,
      gender: g,
      muscle: m,
      weight: w,
      ease: outerEase,
      wallThick: isCoat ? 0.0085 : 0.007,
      frontOpenRad: openAngle,
      skirtFlare: isCoat ? 0.85 + garmentFit * 0.45 : 0.15,
      neckScoop: 0.06,
    });
    const outerMesh = new THREE.Mesh(outerGeo, topMat);
    outerMesh.name = isCoat ? 'Garment_TrenchCoat_Body' : isSuit ? 'Garment_Suit_Jacket' : 'Garment_Jacket';
    outerMesh.position.set(0, hipBaseY, 0);
    outerMesh.castShadow = true;
    outerMesh.receiveShadow = true;
    charGroup.add(outerMesh);
    outlineTargets.push(outerMesh);

    // Tall Structured Trench Collar / Jacket Collar wrapping around the back & sides of neck
    const collarHeight = isCoat ? 0.078 : 0.056;
    const collarGeo = new THREE.CylinderGeometry(
      isCoat ? 0.088 : 0.082,
      0.086,
      collarHeight,
      28,
      2,
      true,
      Math.PI * 0.66,
      Math.PI * 1.68
    );
    const collarMesh = new THREE.Mesh(collarGeo, topMat);
    collarMesh.name = 'Garment_Outer_Collar';
    collarMesh.material.side = THREE.DoubleSide;
    collarMesh.position.set(0, hipBaseY + 0.515, -0.006);
    collarMesh.rotation.x = -0.14;
    collarMesh.castShadow = true;
    charGroup.add(collarMesh);
    outlineTargets.push(collarMesh);

    // Wide Beveled Notched Lapels (left & right) framing the chest opening
    const lapelSpread = 0.02 + openAngle * 0.055;
    for (const side of [-1, 1]) {
      const lapelShape = new THREE.Shape();
      lapelShape.moveTo(0, 0);
      lapelShape.lineTo(side * (isCoat ? 0.058 : 0.044), -0.03);
      lapelShape.lineTo(side * (isCoat ? 0.048 : 0.036), -0.11);
      lapelShape.lineTo(side * 0.024, -0.12);
      lapelShape.lineTo(side * 0.038, -0.25);
      lapelShape.lineTo(0, -0.26);
      lapelShape.closePath();

      const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, {
        depth: 0.007,
        bevelEnabled: true,
        bevelSize: 0.0025,
        bevelThickness: 0.0025,
        bevelSegments: 2,
      });
      const lapel = new THREE.Mesh(lapelGeo, isCoat ? topMat : coatLiningMat);
      lapel.name = side === -1 ? 'Garment_Lapel_L' : 'Garment_Lapel_R';
      lapel.position.set(
        side * (0.036 + lapelSpread * 0.45),
        hipBaseY + 0.495,
        chestD + outerEase - 0.002
      );
      lapel.rotation.y = side * 0.34;
      lapel.rotation.x = -0.12;
      lapel.rotation.z = side * 0.06;
      lapel.castShadow = true;
      charGroup.add(lapel);
      outlineTargets.push(lapel);
    }

    if (isCoat) {
      // Shoulder Epaulets + Trench Storm Flap across upper back
      for (const side of [-1, 1]) {
        const epGeo = new THREE.BoxGeometry(0.088, 0.012, 0.036);
        const ep = new THREE.Mesh(epGeo, topMat);
        ep.name = side === -1 ? 'Garment_Coat_Epaulet_L' : 'Garment_Coat_Epaulet_R';
        ep.position.set(side * (shoulderW * 0.72), hipBaseY + 0.486, 0.0);
        ep.rotation.z = -side * 0.24;
        charGroup.add(ep);

        const epBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.006, 12), accentMat);
        epBtn.position.set(side * (shoulderW * 0.54), hipBaseY + 0.502, 0.002);
        charGroup.add(epBtn);
      }

      // Double-breasted Coat Buttons along front edges
      for (const side of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.007, 14), accentMat);
          btn.rotation.x = Math.PI / 2;
          btn.position.set(
            side * (0.042 + openAngle * 0.075),
            hipBaseY + 0.25 - row * 0.082,
            chestD + outerEase + 0.008
          );
          charGroup.add(btn);
        }
      }

      // Trench Coat Waist Belt + Buckle + Hanging Tail (wraps OUTSIDE the coat waist)
      const coatBeltCurve = new THREE.CatmullRomCurve3(
        Array.from({ length: 18 }, (_, idx) => {
          const ang = (idx / 18) * Math.PI * 2;
          return new THREE.Vector3(
            Math.cos(ang) * (waistW + outerEase + 0.012),
            hipBaseY + 0.145,
            Math.sin(ang) * (chestD * 0.94 + outerEase + 0.01)
          );
        }),
        true
      );
      const coatBelt = new THREE.Mesh(
        new THREE.TubeGeometry(coatBeltCurve, 32, 0.018, 10, true),
        topMat
      );
      coatBelt.name = 'Garment_Coat_WaistBelt';
      coatBelt.scale.set(1, 1.35, 1);
      coatBelt.castShadow = true;
      charGroup.add(coatBelt);
      outlineTargets.push(coatBelt);

      // Belt buckle (only when coat isn't wide open) or hanging tied belt ends on sides
      if (coatOpenness < 0.35) {
        const coatBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.038, 0.018), accentMat);
        coatBuckle.position.set(0, hipBaseY + 0.145, chestD * 0.94 + outerEase + 0.016);
        charGroup.add(coatBuckle);
      } else {
        // Tied belt tails hanging naturally on left hip when coat is open
        const tailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-waistW - outerEase - 0.004, hipBaseY + 0.145, 0.04),
          new THREE.Vector3(-waistW - outerEase - 0.022, hipBaseY + 0.03, 0.055),
          new THREE.Vector3(-waistW - outerEase - 0.03, hipBaseY - 0.11, 0.065),
        ]);
        const beltTail = new THREE.Mesh(
          buildTaperedSweepGeometry(tailCurve, () => 0.016, 0.38, 10, 8),
          topMat
        );
        beltTail.name = 'Garment_Coat_BeltTail';
        charGroup.add(beltTail);
      }
    }
  } else if (hints.topStyle === 'armor') {
    const chestPlate = new THREE.Mesh(
      buildLayeredGarmentTorsoGeometry({
        tMin: 0.34,
        tMax: 0.9,
        shoulderW,
        chestD,
        waistW,
        hipW,
        gender: g,
        muscle: m,
        weight: w,
        ease: 0.016 + fitEase * 0.6,
        wallThick: 0.01,
        frontOpenRad: 0,
        neckScoop: 0.05,
      }),
      topMat
    );
    chestPlate.name = 'Garment_Armor_Chestplate';
    chestPlate.position.set(0, hipBaseY, 0);
    chestPlate.castShadow = true;
    charGroup.add(chestPlate);
    outlineTargets.push(chestPlate);

    for (const side of [-1, 1]) {
      const pauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.082 * limbScale, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.6),
        accentMat
      );
      pauldron.name = side === -1 ? 'Garment_Armor_Pauldron_L' : 'Garment_Armor_Pauldron_R';
      pauldron.position.set(side * (shoulderW + 0.012), hipBaseY + 0.465, 0);
      pauldron.rotation.z = -side * 0.42;
      charGroup.add(pauldron);
      outlineTargets.push(pauldron);
    }
  } else if (hints.topStyle === 'hoodie') {
    const hoodCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.06, hipBaseY + 0.48, 0.056),
      new THREE.Vector3(-0.086, hipBaseY + 0.525, 0.0),
      new THREE.Vector3(0, hipBaseY + 0.538, -0.078),
      new THREE.Vector3(0.086, hipBaseY + 0.525, 0.0),
      new THREE.Vector3(0.06, hipBaseY + 0.48, 0.056),
    ]);
    const hoodCollar = new THREE.Mesh(
      buildTaperedSweepGeometry(hoodCurve, (t) => 0.025 + Math.sin(t * Math.PI) * 0.014, 0.85, 18, 10),
      topMat
    );
    hoodCollar.name = 'Garment_Hoodie_HoodCollar';
    charGroup.add(hoodCollar);
    outlineTargets.push(hoodCollar);

    // Kangaroo front pocket on hoodie
    const pocketGeo = new THREE.BoxGeometry(waistW * 1.45, 0.125, 0.026);
    const pocket = new THREE.Mesh(pocketGeo, topMat);
    pocket.name = 'Garment_Hoodie_Pocket';
    pocket.position.set(0, hipBaseY + 0.15, chestD * 0.85 + fitEase);
    charGroup.add(pocket);
  }

  // Trousers Waist Belt & Buckle (shown when not hidden by closed coat)
  if (hints.topStyle !== 'coat' && hints.topStyle !== 'dress') {
    const beltCurve = new THREE.CatmullRomCurve3(
      Array.from({ length: 16 }, (_, idx) => {
        const ang = (idx / 16) * Math.PI * 2;
        return new THREE.Vector3(
          Math.cos(ang) * (waistW * 1.13 + fitEase * 0.4),
          hipBaseY + 0.085,
          Math.sin(ang) * (chestD * 0.96 + fitEase * 0.4)
        );
      }),
      true
    );
    const belt = new THREE.Mesh(new THREE.TubeGeometry(beltCurve, 28, 0.016, 10, true), shoesMat);
    belt.name = 'Garment_Belt';
    belt.castShadow = true;
    charGroup.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.03, 0.016), accentMat);
    buckle.position.set(0, hipBaseY + 0.085, chestD * 0.98 + fitEase * 0.4);
    charGroup.add(buckle);
  }

  // 3) Real 3D Neckwear Accessory (Scarf or Tie)
  if (hints.neckAccessory === 'scarf') {
    const scarfRingCurve = new THREE.CatmullRomCurve3(
      Array.from({ length: 14 }, (_, idx) => {
        const ang = (idx / 14) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(ang) * 0.072, hipBaseY + 0.505, Math.sin(ang) * 0.068);
      }),
      true
    );
    const scarfWrap = new THREE.Mesh(
      new THREE.TubeGeometry(scarfRingCurve, 28, 0.026, 12, true),
      fabricAccentMat
    );
    scarfWrap.name = 'Accessory_Scarf_Wrap';
    scarfWrap.castShadow = true;
    charGroup.add(scarfWrap);
    outlineTargets.push(scarfWrap);

    const scarfTailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.024, hipBaseY + 0.495, 0.068),
      new THREE.Vector3(-0.028, hipBaseY + 0.36, chestD + 0.026),
      new THREE.Vector3(-0.018, hipBaseY + 0.19, chestD + 0.02),
    ]);
    const scarfTail = new THREE.Mesh(
      buildTaperedSweepGeometry(scarfTailCurve, (t) => 0.028 * (1 - t * 0.15), 0.42, 12, 8),
      fabricAccentMat
    );
    scarfTail.name = 'Accessory_Scarf_Tail';
    scarfTail.castShadow = true;
    charGroup.add(scarfTail);
  } else if (hints.neckAccessory === 'tie') {
    const tieKnot = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.024, 4), fabricAccentMat);
    tieKnot.name = 'Accessory_Tie_Knot';
    tieKnot.position.set(0, hipBaseY + 0.482, 0.062);
    tieKnot.rotation.z = Math.PI;
    tieKnot.rotation.y = Math.PI / 4;
    charGroup.add(tieKnot);

    const tieCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, hipBaseY + 0.475, 0.066),
      new THREE.Vector3(0, hipBaseY + 0.34, chestD + 0.016),
      new THREE.Vector3(0, hipBaseY + 0.18, chestD + 0.008),
    ]);
    const tieBlade = new THREE.Mesh(
      buildTaperedSweepGeometry(tieCurve, (t) => 0.012 + Math.sin(t * Math.PI * 0.85) * 0.015, 0.25, 10, 8),
      fabricAccentMat
    );
    tieBlade.name = 'Accessory_Tie_Blade';
    charGroup.add(tieBlade);
  }

  // Organic Flared Neck (blends smoothly from clavicles up into base of skull)
  const neckPts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(0.074 + m * 0.014, 0.008), // trapezius flare
    new THREE.Vector2(0.052 + m * 0.008, 0.045),
    new THREE.Vector2(0.045 + m * 0.007, 0.085),
    new THREE.Vector2(0.049 + m * 0.007, 0.13),
    new THREE.Vector2(0.001, 0.135),
  ];
  const neckGeo = new THREE.LatheGeometry(neckPts, 24);
  neckGeo.computeVertexNormals();
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.name = 'Body_Neck';
  neck.position.set(0, hipBaseY + 0.47, 0.002);
  neck.rotation.x = 0.06; // subtle organic forward cervical angle
  neck.castShadow = true;
  charGroup.add(neck);
  outlineTargets.push(neck);

  // Expressive Organic Head scaled & sculpted from mapped image parameters (realistic ~7.5-7.8 head ratio)
  const faceW = phenotype.faceWidth ?? 0.5;
  const jawS = phenotype.jawStrength ?? 0.5;
  const eyeSize = phenotype.eyeSize ?? 0.5;
  const eyeTilt = phenotype.eyeTilt ?? 0.5;
  const noseSize = phenotype.noseSize ?? 0.5;
  const headScaleFactor = 0.78 + (phenotype.headScale ?? 0.48) * 0.24;
  const hairVolMult = 0.82 + (phenotype.hairVolume ?? 0.55) * 0.4;

  const headY = hipBaseY + 0.6;
  const headGroup = new THREE.Group();
  headGroup.position.set(0, headY + 0.076 * headScaleFactor, 0.012);
  headGroup.scale.setScalar(headScaleFactor);
  headGroup.rotation.y = hints.pose === 'relaxed' ? 0.04 : 0; // slight natural head turn
  headGroup.rotation.z = hints.pose === 'relaxed' ? -0.025 : 0;

  const headMesh = new THREE.Mesh(
    buildSculptedHeadGeometry(g, phenotype.age, w, faceW, jawS, noseSize),
    skinMat
  );
  headMesh.name = 'Body_Head';
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headGroup.add(headMesh);
  outlineTargets.push(headMesh);

  // Clearly Visible Anatomical Upper Lip (Cupid's Bow), Lower Lip Pillow & Mouth Parting Crease
  const mouthZ = (mx: number, my: number) =>
    evaluateFrontHeadZ(mx, my, g, phenotype.age, w, faceW, jawS, noseSize) + 0.0014;

  const upperLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.02, -0.044, mouthZ(-0.02, -0.044)),
    new THREE.Vector3(-0.006, -0.039, mouthZ(-0.006, -0.039)),
    new THREE.Vector3(0, -0.041, mouthZ(0, -0.041)),
    new THREE.Vector3(0.006, -0.039, mouthZ(0.006, -0.039)),
    new THREE.Vector3(0.02, -0.044, mouthZ(0.02, -0.044)),
  ]);
  const upperLipMesh = new THREE.Mesh(
    buildTaperedSweepGeometry(
      upperLipCurve,
      (t) => 0.0031 * Math.sin(t * Math.PI) + 0.0007,
      0.88,
      14,
      8
    ),
    lipMat
  );
  upperLipMesh.name = 'Body_UpperLip';
  headGroup.add(upperLipMesh);

  const lowerLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.017, -0.047, mouthZ(-0.017, -0.047)),
    new THREE.Vector3(0, -0.0505, mouthZ(0, -0.0505) + 0.0008),
    new THREE.Vector3(0.017, -0.047, mouthZ(0.017, -0.047)),
  ]);
  const lowerLipMesh = new THREE.Mesh(
    buildTaperedSweepGeometry(
      lowerLipCurve,
      (t) => 0.0036 * Math.sin(t * Math.PI) + 0.0006,
      0.92,
      12,
      8
    ),
    lipMat
  );
  lowerLipMesh.name = 'Body_LowerLip';
  headGroup.add(lowerLipMesh);

  const mouthPartCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.021, -0.045, mouthZ(-0.021, -0.045) + 0.0012),
    new THREE.Vector3(-0.008, -0.0448, mouthZ(-0.008, -0.0448) + 0.0018),
    new THREE.Vector3(0, -0.0452, mouthZ(0, -0.0452) + 0.0019),
    new THREE.Vector3(0.008, -0.0448, mouthZ(0.008, -0.0448) + 0.0018),
    new THREE.Vector3(0.021, -0.045, mouthZ(0.021, -0.045) + 0.0012),
  ]);
  const mouthLine = new THREE.Mesh(
    buildTaperedSweepGeometry(
      mouthPartCurve,
      (t) => 0.00085 * Math.sin(t * Math.PI) + 0.00025,
      1.0,
      14,
      6
    ),
    inkLineMat
  );
  mouthLine.name = 'Body_MouthLine';
  headGroup.add(mouthLine);

  // Sculpted Organic Curved Ears
  const earShape = new THREE.Shape();
  earShape.moveTo(0, -0.019);
  earShape.bezierCurveTo(0.015, -0.019, 0.019, 0.006, 0.012, 0.022);
  earShape.bezierCurveTo(0.004, 0.03, -0.009, 0.024, -0.008, 0.0);
  earShape.bezierCurveTo(-0.008, -0.012, -0.004, -0.019, 0, -0.019);
  const earGeo = new THREE.ExtrudeGeometry(earShape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelSize: 0.003,
    bevelThickness: 0.003,
    bevelSegments: 2,
  });
  earGeo.center();

  const earXOffset = 0.088 + faceW * 0.014;
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(side * earXOffset, -0.005, -0.008);
    ear.rotation.y = side * (Math.PI / 2 - 0.32);
    ear.rotation.z = -side * 0.12;
    ear.castShadow = true;
    headGroup.add(ear);
  }

  // Semi-Realistic Anatomical Eyes (almond sclera + circular iris/pupil caps + eyelids)
  const eyeScale = 0.86 + eyeSize * 0.24; // restrained semi-realistic scale (no anime eyes)
  const tiltY = (eyeTilt - 0.5) * 0.0065;
  for (const side of [-1, 1]) {
    const eyeX = side * (0.032 + faceW * 0.004);
    const eyeY = 0.012;
    const eyeZ = 0.0875;

    const eyeContainer = new THREE.Group();
    eyeContainer.position.set(eyeX, eyeY, eyeZ);
    eyeContainer.scale.setScalar(eyeScale);
    // Subtle outward gaze angle following head curvature
    eyeContainer.rotation.y = side * 0.12;

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 22, 18), scleraMat);
    sclera.scale.set(1.14, 0.8, 0.84);
    sclera.castShadow = false;
    sclera.receiveShadow = false;

    // Circular spherical caps oriented +Z so iris/pupil sit flush on sclera without UV stretching
    const limbalCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 24, 14, 0, Math.PI * 2, 0, 0.48),
      limbalMat
    );
    limbalCap.rotation.x = Math.PI / 2;
    limbalCap.castShadow = false;
    limbalCap.receiveShadow = false;

    const irisCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.0122, 24, 14, 0, Math.PI * 2, 0, 0.42),
      irisMat
    );
    irisCap.rotation.x = Math.PI / 2;
    irisCap.castShadow = false;
    irisCap.receiveShadow = false;

    const pupilCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.0124, 20, 12, 0, Math.PI * 2, 0, 0.21),
      pupilMat
    );
    pupilCap.rotation.x = Math.PI / 2;
    pupilCap.castShadow = false;
    pupilCap.receiveShadow = false;

    const catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.0013, 10, 8), catchlightMat);
    catchlight.position.set(-0.0022, 0.0023, 0.0121);

    eyeContainer.add(sclera, limbalCap, irisCap, pupilCap, catchlight);

    // Subtle Upper Eyelid Fold + Thin Lash Line + Lower Eyelid Rim framing the eye aperture cleanly
    const upperLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(eyeX - 0.0145 * side * eyeScale, eyeY + 0.003 - tiltY * 0.5, eyeZ + 0.007),
      new THREE.Vector3(eyeX, eyeY + 0.012 * eyeScale, eyeZ + 0.0125 * eyeScale),
      new THREE.Vector3(eyeX + 0.0155 * side * eyeScale, eyeY + 0.0025 + tiltY, eyeZ + 0.0055),
    ]);
    const upperLid = new THREE.Mesh(
      buildTaperedSweepGeometry(upperLidCurve, (t) => 0.0021 * (0.45 + 0.55 * Math.sin(t * Math.PI)), 1.2, 10, 8),
      eyelidMat
    );
    const lash = new THREE.Mesh(
      buildTaperedSweepGeometry(upperLidCurve, (t) => 0.0012 * (0.4 + 0.6 * Math.sin(t * Math.PI)), 1.1, 10, 8),
      lashMat
    );
    lash.position.y = -0.0006;

    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(eyeX - 0.0125 * side * eyeScale, eyeY - 0.003 - tiltY * 0.4, eyeZ + 0.0075),
      new THREE.Vector3(eyeX, eyeY - 0.0105 * eyeScale, eyeZ + 0.011 * eyeScale),
      new THREE.Vector3(eyeX + 0.0135 * side * eyeScale, eyeY - 0.003 + tiltY * 0.6, eyeZ + 0.006),
    ]);
    const lowerLid = new THREE.Mesh(
      buildTaperedSweepGeometry(lowerLidCurve, (t) => 0.0014 * Math.sin(t * Math.PI) + 0.0003, 1.05, 10, 8),
      eyelidMat
    );

    // Semi-realistic Eyebrow sitting cleanly on brow ridge above the eye socket
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(eyeX - 0.016 * side, eyeY + 0.025 * eyeScale - tiltY * 0.5, eyeZ + 0.009),
      new THREE.Vector3(eyeX + 0.003 * side, eyeY + 0.031 * eyeScale, eyeZ + 0.011),
      new THREE.Vector3(eyeX + 0.021 * side, eyeY + 0.024 * eyeScale + tiltY, eyeZ + 0.003),
    ]);
    const brow = new THREE.Mesh(
      buildTaperedSweepGeometry(browCurve, (t) => 0.0032 * (1 - t * 0.68), 0.78, 10, 8),
      hairMat
    );

    headGroup.add(eyeContainer, upperLid, lash, lowerLid, brow);

    // Graphic-Novel Wolf Among Us Facial Ink Crease (subtle upper lid fold & brow expression line)
    if (isNoir) {
      const lidCreaseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(eyeX - 0.012 * side * eyeScale, eyeY + 0.012 * eyeScale, eyeZ + 0.008),
        new THREE.Vector3(eyeX, eyeY + 0.0165 * eyeScale, eyeZ + 0.0115 * eyeScale),
        new THREE.Vector3(eyeX + 0.013 * side * eyeScale, eyeY + 0.011 * eyeScale, eyeZ + 0.006),
      ]);
      const lidCrease = new THREE.Mesh(
        buildTaperedSweepGeometry(lidCreaseCurve, (t) => 0.00055 * Math.sin(t * Math.PI) + 0.00015, 1.0, 8, 6),
        inkLineMat
      );
      headGroup.add(lidCrease);
    }
  }

  // Subtle Telltale comic ink bridge, mouth-corner & chin accent lines in Noir mode
  if (isNoir) {
    const glabellaCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.0038, 0.036, 0.109),
      new THREE.Vector3(-0.0044, 0.024, 0.111),
    ]);
    const glabella = new THREE.Mesh(
      buildTaperedSweepGeometry(glabellaCurve, (t) => 0.00045 * Math.sin(t * Math.PI) + 0.00012, 1.0, 6, 5),
      inkLineMat
    );
    const chinNotchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.0065, -0.062, 0.0935),
      new THREE.Vector3(0, -0.064, 0.0955),
      new THREE.Vector3(0.0065, -0.062, 0.0935),
    ]);
    const chinNotch = new THREE.Mesh(
      buildTaperedSweepGeometry(chinNotchCurve, (t) => 0.00045 * Math.sin(t * Math.PI) + 0.0001, 1.0, 6, 5),
      inkLineMat
    );
    headGroup.add(glabella, chinNotch);

    // Subtle graphic-novel mouth corner ticks
    for (const side of [-1, 1]) {
      const mouthCornerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.019, -0.0445, 0.0985),
        new THREE.Vector3(side * 0.0235, -0.0465, 0.0955),
      ]);
      const mouthTick = new THREE.Mesh(
        buildTaperedSweepGeometry(mouthCornerCurve, (t) => 0.00042 * (1 - t * 0.65), 1.0, 5, 5),
        inkLineMat
      );
      headGroup.add(mouthTick);
    }
  }

  // Sculpted Volume-Controlled Facial Hair (none | stubble | mustache | goatee | beard)
  const fhVol = Math.max(0.08, Math.min(1, phenotype.facialHairVolume ?? 0.5));
  if (hints.facialHair !== 'none') {
    const stubbleMat =
      hints.facialHair === 'stubble'
        ? makeMat(shadeHex(phenotype.skinColor, -0.18 - fhVol * 0.22), {
            kind: 'skin',
            roughness: 0.9,
          })
        : hairMat;

    if (hints.facialHair === 'beard' || hints.facialHair === 'stubble') {
      const jawWrap = new THREE.SphereGeometry(
        0.094,
        28,
        18,
        0,
        Math.PI * 2,
        Math.PI * 0.54,
        Math.PI * 0.46
      );
      const beardThickness = hints.facialHair === 'beard' ? 0.84 + fhVol * 0.14 : 0.82 + fhVol * 0.05;
      const beardDrop = hints.facialHair === 'beard' ? 1.08 + fhVol * 0.26 : 0.96 + fhVol * 0.04;
      jawWrap.scale(beardThickness * (0.88 + faceW * 0.12), beardDrop, 0.94 + fhVol * 0.08);
      const beard = new THREE.Mesh(jawWrap, stubbleMat);
      beard.name = 'FacialHair_Beard';
      beard.position.set(0, -0.025 - fhVol * 0.004, 0.015 + fhVol * 0.004);
      headGroup.add(beard);
    }

    if (hints.facialHair === 'goatee') {
      const chinBeard = new THREE.Mesh(
        new THREE.SphereGeometry(0.024 + fhVol * 0.014, 18, 14),
        hairMat
      );
      chinBeard.name = 'FacialHair_Goatee';
      chinBeard.scale.set(0.95, 1.3 + fhVol * 0.45, 0.72);
      chinBeard.position.set(0, -0.082 - fhVol * 0.008, 0.072 + fhVol * 0.006);
      headGroup.add(chinBeard);
    }

    if (
      hints.facialHair === 'mustache' ||
      hints.facialHair === 'goatee' ||
      hints.facialHair === 'beard'
    ) {
      const stacheWidth = 0.022 + fhVol * 0.012;
      const stacheR = 0.0038 + fhVol * 0.0042;
      const stacheCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-stacheWidth, -0.041, 0.088),
        new THREE.Vector3(0, -0.036, 0.101 + fhVol * 0.003),
        new THREE.Vector3(stacheWidth, -0.041, 0.088),
      ]);
      const stache = new THREE.Mesh(
        buildTaperedSweepGeometry(stacheCurve, (t) => stacheR * Math.sin(t * Math.PI) + 0.0008, 0.9, 12, 8),
        hairMat
      );
      stache.name = 'FacialHair_Mustache';
      headGroup.add(stache);
    }
  }

  // Glasses
  if (hints.hasGlasses) {
    const frameMat = makeMat('#181E28', { kind: 'metal', roughness: 0.25, metalness: 0.85 });
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: '#BAE6FD',
      roughness: 0.08,
      transparent: true,
      opacity: 0.3,
    });
    for (const side of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0028, 10, 24), frameMat);
      ring.position.set(side * 0.034, 0.013, 0.108);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.0195, 22), lensMat);
      lens.position.set(side * 0.034, 0.013, 0.107);
      headGroup.add(ring, lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.0035, 0.0035), frameMat);
    bridge.position.set(0, 0.016, 0.108);
    headGroup.add(bridge);
  }

  // Sculpted Organic Tapered Hair (classic + concept-art styles: Wolf Noir, KOF, Tekken, Cavaleiros)
  if (hints.hairStyle !== 'bald') {
    const isTightSideStyle =
      hints.hairStyle === 'tekken_mohawk' || hints.hairStyle === 'undercut_noir';
    const capMat = isTightSideStyle
      ? makeMat(shadeHex(phenotype.hairColor, -0.28), { kind: 'hair', roughness: 0.78 })
      : hairMat;

    const capGeo = new THREE.SphereGeometry(
      0.1055 * (isTightSideStyle ? 0.96 : 0.95 + hairVolMult * 0.07),
      32,
      24,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.52
    );
    capGeo.scale(0.87 + faceW * 0.14, 1.1 + hairVolMult * 0.04, 1.03);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.name = 'Hair_BaseCap';
    cap.position.set(0, 0.022, -0.012);
    cap.rotation.x = -0.34;
    cap.castShadow = true;
    headGroup.add(cap);
    outlineTargets.push(cap);

    const usesClassicBangs =
      hints.hairStyle === 'short' ||
      hints.hairStyle === 'bob' ||
      hints.hairStyle === 'long' ||
      hints.hairStyle === 'ponytail' ||
      hints.hairStyle === 'braided' ||
      hints.hairStyle === 'spiky';

    if (usesClassicBangs) {
      // Tapered front & side swept bangs (above brow line so eyes & eyebrows stay clear)
      for (let i = -3; i <= 3; i++) {
        const xOff = i * 0.023;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xOff * 0.45, 0.118, 0.012),
          new THREE.Vector3(xOff * 1.02, 0.098, 0.08),
          new THREE.Vector3(xOff * 1.32 + 0.014, 0.06 - Math.abs(i) * 0.002, 0.09 - Math.abs(i) * 0.008),
        ]);
        const baseR = (0.015 - Math.abs(i) * 0.0012) * hairVolMult;
        const lock = new THREE.Mesh(
          buildTaperedSweepGeometry(curve, (t) => baseR * (1 - t * 0.86), 1.4, 12, 10),
          hairMat
        );
        lock.castShadow = true;
        headGroup.add(lock);
      }
    }

    if (!isTightSideStyle && hints.hairStyle !== 'afro') {
      // Natural sideburns / temple locks framing ears
      for (const side of [-1, 1]) {
        const sideLock = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.082, 0.068, 0.032),
          new THREE.Vector3(side * 0.095, 0.025, 0.025),
          new THREE.Vector3(side * 0.088, -0.022, 0.02),
        ]);
        const temple = new THREE.Mesh(
          buildTaperedSweepGeometry(sideLock, (t) => 0.013 * (1 - t * 0.82), 1.35, 10, 8),
          hairMat
        );
        headGroup.add(temple);
      }
    }

    if (hints.hairStyle === 'long' || hints.hairStyle === 'bob' || hints.hairStyle === 'braided') {
      const dropLen = hints.hairStyle === 'bob' ? 0.17 : 0.39;
      for (let i = -4; i <= 4; i++) {
        const ang = i * 0.32;
        const rx = Math.sin(ang) * 0.098;
        const rz = -Math.cos(ang) * 0.094 - 0.008;
        const strand = new THREE.CatmullRomCurve3([
          new THREE.Vector3(rx * 0.82, 0.055, rz * 0.82),
          new THREE.Vector3(rx * 1.14, -0.07, rz * 1.08),
          new THREE.Vector3(rx * (hints.hairStyle === 'bob' ? 0.96 : 1.08), -dropLen, rz * 1.12),
        ]);
        const strandGeo = buildTaperedSweepGeometry(
          strand,
          (t) => (hints.hairStyle === 'braided' ? 0.022 : 0.028) * (1 - Math.pow(t, 1.4) * 0.82),
          1.4,
          16,
          10
        );
        const tube = new THREE.Mesh(strandGeo, hairMat);
        tube.castShadow = true;
        headGroup.add(tube);
        outlineTargets.push(tube);
      }
    } else if (hints.hairStyle === 'ponytail') {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.007, 8, 18), accentMat);
      tie.position.set(0, 0.04, -0.102);
      tie.rotation.x = 0.6;
      headGroup.add(tie);

      const tailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.04, -0.102),
        new THREE.Vector3(0, -0.01, -0.172),
        new THREE.Vector3(0.022, -0.19, -0.192),
        new THREE.Vector3(0.042, -0.34, -0.145),
      ]);
      const tail = new THREE.Mesh(
        buildTaperedSweepGeometry(tailCurve, (t) => 0.036 * Math.sin(t * 2.2 + 0.35) * (1 - t * 0.72), 1.3, 18, 12),
        hairMat
      );
      tail.castShadow = true;
      headGroup.add(tail);
      outlineTargets.push(tail);
    } else if (hints.hairStyle === 'afro') {
      const puffs: Array<[number, number, number, number]> = [
        [0, 0.055, -0.015, 0.145],
        [-0.075, 0.06, 0.01, 0.095],
        [0.075, 0.06, 0.01, 0.095],
        [0, 0.105, -0.025, 0.105],
        [-0.055, 0.03, -0.075, 0.095],
        [0.055, 0.03, -0.075, 0.095],
      ];
      for (const [px, py, pz, pr] of puffs) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(pr, 18, 14), hairMat);
        puff.position.set(px, py, pz);
        puff.castShadow = true;
        headGroup.add(puff);
        outlineTargets.push(puff);
      }
    } else if (hints.hairStyle === 'spiky') {
      for (let i = 0; i < 11; i++) {
        const angle = (i - 5) * 0.24;
        const spikeCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.sin(angle) * 0.042, 0.088, Math.cos(angle) * 0.03 - 0.01),
          new THREE.Vector3(Math.sin(angle) * 0.072, 0.135, Math.cos(angle) * 0.05),
          new THREE.Vector3(Math.sin(angle) * 0.095, 0.176, Math.cos(angle) * 0.068),
        ]);
        const spike = new THREE.Mesh(
          buildTaperedSweepGeometry(spikeCurve, (t) => 0.024 * (1 - t * 0.92), 1.35, 10, 8),
          hairMat
        );
        headGroup.add(spike);
      }
    } else if (hints.hairStyle === 'wolf_slick') {
      // The Wolf Among Us (Bigby Wolf): swept-back tousled noir mane + stray temple locks + shaggy nape
      for (let i = -3; i <= 3; i++) {
        const xOff = i * 0.022;
        const sweep = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xOff * 0.72, 0.078, 0.074 - Math.abs(i) * 0.008),
          new THREE.Vector3(xOff * 0.95, 0.128 * (0.94 + hairVolMult * 0.08), 0.02),
          new THREE.Vector3(xOff * 1.12, 0.072, -0.092),
          new THREE.Vector3(xOff * 1.05, -0.048 - (i % 2 === 0 ? 0.022 : 0), -0.106),
        ]);
        const ridge = new THREE.Mesh(
          buildTaperedSweepGeometry(
            sweep,
            (t) => (0.022 - Math.abs(i) * 0.0014) * hairVolMult * (1 - t * 0.65),
            1.45,
            16,
            10
          ),
          hairMat
        );
        ridge.castShadow = true;
        headGroup.add(ridge);
        outlineTargets.push(ridge);
      }
      // Two loose rugged noir strands framing forehead safely above brows
      for (const side of [-1, 1]) {
        const stray = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.028, 0.104, 0.068),
          new THREE.Vector3(side * 0.042, 0.078, 0.092),
          new THREE.Vector3(side * 0.052, 0.054, 0.088),
        ]);
        const strayMesh = new THREE.Mesh(
          buildTaperedSweepGeometry(stray, (t) => 0.0095 * (1 - t * 0.85), 1.3, 10, 8),
          hairMat
        );
        headGroup.add(strayMesh);
      }
    } else if (hints.hairStyle === 'kof_flame') {
      // The King of Fighters (Kyo / Iori): dramatic asymmetric razor bangs + spiky collar tails
      for (let i = 0; i < 6; i++) {
        const startX = -0.062 + i * 0.026;
        const asymLock = new THREE.CatmullRomCurve3([
          new THREE.Vector3(startX, 0.12, 0.015),
          new THREE.Vector3(startX + 0.042, 0.082 - i * 0.007, 0.086),
          new THREE.Vector3(startX + 0.074, 0.022 - i * 0.011, 0.084 - i * 0.006),
        ]);
        const lock = new THREE.Mesh(
          buildTaperedSweepGeometry(asymLock, (t) => 0.016 * hairVolMult * (1 - t * 0.9), 1.5, 14, 10),
          hairMat
        );
        lock.castShadow = true;
        headGroup.add(lock);
        outlineTargets.push(lock);
      }
      for (let i = -3; i <= 3; i++) {
        const ang = i * 0.35;
        const backSpike = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.sin(ang) * 0.085, 0.05, -Math.cos(ang) * 0.085),
          new THREE.Vector3(Math.sin(ang) * 0.115, -0.045, -Math.cos(ang) * 0.112),
          new THREE.Vector3(Math.sin(ang) * 0.132, -0.135, -Math.cos(ang) * 0.14),
        ]);
        const tail = new THREE.Mesh(
          buildTaperedSweepGeometry(backSpike, (t) => 0.02 * (1 - t * 0.88), 1.4, 12, 8),
          hairMat
        );
        headGroup.add(tail);
        outlineTargets.push(tail);
      }
    } else if (hints.hairStyle === 'tekken_jin') {
      // Tekken (Jin / Kazuya): angular forward-swept warrior spikes + bold cheek-framing temple locks
      for (let i = -4; i <= 4; i++) {
        const xSpread = i * 0.022;
        const fwdSpike = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xSpread * 0.5, 0.095, -0.025),
          new THREE.Vector3(xSpread * 1.15, 0.158 * (0.9 + hairVolMult * 0.12), 0.035),
          new THREE.Vector3(xSpread * 1.42, 0.195 - Math.abs(i) * 0.008, 0.082 - Math.abs(i) * 0.012),
        ]);
        const blade = new THREE.Mesh(
          buildTaperedSweepGeometry(fwdSpike, (t) => 0.024 * hairVolMult * (1 - t * 0.92), 1.55, 12, 10),
          hairMat
        );
        blade.castShadow = true;
        headGroup.add(blade);
        outlineTargets.push(blade);
      }
      for (const side of [-1, 1]) {
        const cheekLock = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.075, 0.072, 0.055),
          new THREE.Vector3(side * 0.092, 0.025, 0.068),
          new THREE.Vector3(side * 0.074, -0.035, 0.08),
        ]);
        const lockMesh = new THREE.Mesh(
          buildTaperedSweepGeometry(cheekLock, (t) => 0.015 * (1 - t * 0.88), 1.4, 10, 8),
          hairMat
        );
        headGroup.add(lockMesh);
      }
    } else if (hints.hairStyle === 'seiya_mane') {
      // Cavaleiros do Zodíaco (Seiya / Ikki): radiating layered warrior spikes & flared rear collar mane
      for (let i = -3; i <= 3; i++) {
        const xOff = i * 0.024;
        const bang = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xOff * 0.5, 0.116, 0.02),
          new THREE.Vector3(xOff * 1.08, 0.086, 0.086),
          new THREE.Vector3(xOff * 1.25, 0.048 - Math.abs(i) * 0.004, 0.095 - Math.abs(i) * 0.006),
        ]);
        headGroup.add(
          new THREE.Mesh(
            buildTaperedSweepGeometry(bang, (t) => 0.016 * hairVolMult * (1 - t * 0.88), 1.45, 12, 8),
            hairMat
          )
        );
      }
      for (let i = 0; i < 12; i++) {
        const ang = (i / 11 - 0.5) * Math.PI * 1.25;
        const rearSpike = new THREE.CatmullRomCurve3([
          new THREE.Vector3(Math.sin(ang) * 0.085, 0.065, -Math.cos(ang) * 0.088),
          new THREE.Vector3(Math.sin(ang) * 0.13, -0.01, -Math.cos(ang) * 0.13),
          new THREE.Vector3(Math.sin(ang) * 0.16, -0.105 - (i % 2) * 0.035, -Math.cos(ang) * 0.165),
        ]);
        const spikeMesh = new THREE.Mesh(
          buildTaperedSweepGeometry(rearSpike, (t) => 0.025 * hairVolMult * (1 - t * 0.9), 1.45, 12, 10),
          hairMat
        );
        spikeMesh.castShadow = true;
        headGroup.add(spikeMesh);
        outlineTargets.push(spikeMesh);
      }
    } else if (hints.hairStyle === 'seiya_flowing') {
      // Cavaleiros do Zodíaco (Shiryu / Saga): epic ultra-long flowing warrior mane + twin front locks
      for (const side of [-1, 1]) {
        const frontLock = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.072, 0.078, 0.055),
          new THREE.Vector3(side * 0.095, -0.04, 0.075),
          new THREE.Vector3(side * 0.085, -0.24, 0.068),
        ]);
        const lockMesh = new THREE.Mesh(
          buildTaperedSweepGeometry(frontLock, (t) => 0.018 * hairVolMult * (1 - t * 0.85), 1.4, 14, 10),
          hairMat
        );
        headGroup.add(lockMesh);
        outlineTargets.push(lockMesh);
      }
      for (let i = -5; i <= 5; i++) {
        const ang = i * 0.25;
        const rx = Math.sin(ang) * 0.102;
        const rz = -Math.cos(ang) * 0.098 - 0.012;
        const epicStrand = new THREE.CatmullRomCurve3([
          new THREE.Vector3(rx * 0.85, 0.06, rz * 0.85),
          new THREE.Vector3(rx * 1.18, -0.14, rz * 1.15),
          new THREE.Vector3(rx * 1.24, -0.36, rz * 1.28),
          new THREE.Vector3(rx * 1.12, -0.54, rz * 1.2),
        ]);
        const tube = new THREE.Mesh(
          buildTaperedSweepGeometry(epicStrand, (t) => 0.029 * hairVolMult * (1 - Math.pow(t, 1.5) * 0.85), 1.45, 18, 10),
          hairMat
        );
        tube.castShadow = true;
        headGroup.add(tube);
        outlineTargets.push(tube);
      }
    } else if (hints.hairStyle === 'tekken_mohawk') {
      // Tekken (Paul / Law / Bryan): tall sculpted central pompadour/mohawk ridge with shaved sides
      for (let i = 0; i < 7; i++) {
        const zStart = 0.078 - i * 0.026;
        const crestH = 0.195 + Math.sin((i / 6) * Math.PI) * 0.038 * hairVolMult;
        const finCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.092, zStart),
          new THREE.Vector3(0, crestH * 0.78, zStart + 0.01),
          new THREE.Vector3(0, crestH, zStart - 0.012),
        ]);
        const fin = new THREE.Mesh(
          buildTaperedSweepGeometry(finCurve, (t) => 0.028 * (1 - t * 0.82), 0.55, 12, 10),
          hairMat
        );
        fin.castShadow = true;
        headGroup.add(fin);
        outlineTargets.push(fin);
      }
    } else if (hints.hairStyle === 'kof_mai') {
      // KOF (Mai / Athena): sleek crown + curved cheek-framing bangs + high dynamic ponytail
      for (const side of [-1, 1]) {
        const cheekWave = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.035, 0.112, 0.055),
          new THREE.Vector3(side * 0.088, 0.052, 0.068),
          new THREE.Vector3(side * 0.082, -0.075, 0.048),
        ]);
        const lock = new THREE.Mesh(
          buildTaperedSweepGeometry(cheekWave, (t) => 0.017 * (1 - t * 0.86), 1.4, 14, 10),
          hairMat
        );
        headGroup.add(lock);
        outlineTargets.push(lock);
      }
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 8, 18), accentMat);
      tie.position.set(0, 0.078, -0.096);
      tie.rotation.x = 0.72;
      headGroup.add(tie);
      for (let i = -1; i <= 1; i++) {
        const tailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(i * 0.01, 0.078, -0.096),
          new THREE.Vector3(i * 0.038, 0.045, -0.178),
          new THREE.Vector3(i * 0.058 + 0.02, -0.15, -0.215),
          new THREE.Vector3(i * 0.048 + 0.03, -0.36, -0.165),
        ]);
        const ribbon = new THREE.Mesh(
          buildTaperedSweepGeometry(tailCurve, (t) => 0.031 * hairVolMult * (1 - t * 0.78), 1.4, 18, 10),
          hairMat
        );
        ribbon.castShadow = true;
        headGroup.add(ribbon);
        outlineTargets.push(ribbon);
      }
    } else if (hints.hairStyle === 'undercut_noir') {
      // Undercut Moderno (Arcane / Noir): close-cropped sides + voluminous wavy side-swept top
      for (let i = -2; i <= 2; i++) {
        const zOff = 0.055 - i * 0.028;
        const wave = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.048, 0.095, zOff),
          new THREE.Vector3(0.005, 0.142 * (0.94 + hairVolMult * 0.08), zOff + 0.012),
          new THREE.Vector3(0.068, 0.102, zOff - 0.006),
        ]);
        const lock = new THREE.Mesh(
          buildTaperedSweepGeometry(wave, (t) => 0.026 * hairVolMult * (0.65 + 0.35 * Math.sin(t * Math.PI)), 1.35, 14, 10),
          hairMat
        );
        lock.castShadow = true;
        headGroup.add(lock);
        outlineTargets.push(lock);
      }
    }
  }

  // Sculpted Hats / Helmets
  if (hints.hatStyle === 'fedora' || hints.hatStyle === 'cap') {
    const hatMat = makeMat(phenotype.accentColor, { kind: 'cloth', roughness: 0.78 });
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(
        hints.hatStyle === 'fedora' ? 0.168 : 0.125,
        hints.hatStyle === 'fedora' ? 0.174 : 0.13,
        0.01,
        28
      ),
      hatMat
    );
    brim.position.set(0, 0.094, hints.hatStyle === 'cap' ? 0.038 : 0);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.108, 0.09, 24), hatMat);
    crown.position.set(0, 0.138, 0);
    headGroup.add(brim, crown);
    outlineTargets.push(brim, crown);
  } else if (hints.hatStyle === 'helmet') {
    const helm = new THREE.Mesh(
      new THREE.SphereGeometry(0.126, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62),
      accentMat
    );
    helm.position.set(0, 0.025, 0);
    headGroup.add(helm);
    outlineTargets.push(helm);
  } else if (hints.hatStyle === 'crown') {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.104, 0.1, 0.032, 20, 1, true),
      makeMat('#F59E0B', { kind: 'metal', roughness: 0.25, metalness: 0.88 })
    );
    band.material.side = THREE.DoubleSide;
    band.position.set(0, 0.102, 0);
    headGroup.add(band);
  }

  // Tapered Organic Horns
  if (hints.hasHorns) {
    const hornMat = makeMat('#2B2320', { kind: 'leather', roughness: 0.52 });
    for (const side of [-1, 1]) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.068, 0.085, 0.02),
        new THREE.Vector3(side * 0.115, 0.145, 0.01),
        new THREE.Vector3(side * 0.135, 0.215, -0.02),
      ]);
      const horn = new THREE.Mesh(
        buildTaperedSweepGeometry(hornCurve, (t) => 0.022 * (1 - t * 0.88), 1.0, 12, 10),
        hornMat
      );
      headGroup.add(horn);
      outlineTargets.push(horn);
    }
  }

  charGroup.add(headGroup);

  // 4) Anatomical Arms (skinMat) + Real 3D Layered Sleeves & Wrist Cuffs
  const armAngleZ = hints.pose === 'a_pose' ? 0.3 : hints.pose === 'action' ? 0.48 : 0.15;
  const hasUpperSleeve = hints.topStyle !== 'tank';
  const hasLongSleeve = hints.topStyle !== 'tshirt' && hints.topStyle !== 'tank';
  const sleeveEase =
    hints.topStyle === 'coat'
      ? 0.015 + fitEase * 0.85
      : hints.topStyle === 'jacket' || hints.topStyle === 'hoodie'
        ? 0.011 + fitEase * 0.65
        : 0.007 + fitEase * 0.45;

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (shoulderW + 0.008), hipBaseY + 0.445, -0.004);
    shoulder.rotation.z = side * armAngleZ;
    if (hints.pose === 'action' && side === 1) {
      shoulder.rotation.x = -0.62;
    }

    const upperArm = new THREE.Mesh(
      buildSculptedLimbGeometry(
        0.045 * limbScale,
        0.041 * limbScale,
        0.035 * limbScale,
        0.27,
        'upperArm',
        m,
        side
      ),
      skinMat
    );
    upperArm.name = side === -1 ? 'Body_UpperArm_L' : 'Body_UpperArm_R';
    upperArm.castShadow = true;
    shoulder.add(upperArm);
    outlineTargets.push(upperArm);

    if (hasUpperSleeve) {
      const sleeveLen = hints.topStyle === 'tshirt' ? 0.175 : 0.265;
      const upperSleeve = new THREE.Mesh(
        buildGarmentSleeveGeometry({
          topR: 0.045 * limbScale,
          midR: 0.041 * limbScale,
          botR: 0.035 * limbScale,
          limbLength: 0.27,
          garmentLength: sleeveLen,
          role: 'upperArm',
          muscle: m,
          side,
          ease: sleeveEase,
          hemFlare: hints.topStyle === 'tshirt' ? 0.005 : 0.003,
          extraTop: 0.003,
          extraBot: hints.topStyle === 'tshirt' ? 0.004 : 0.002,
        }),
        topMat
      );
      upperSleeve.name = side === -1 ? 'Garment_UpperSleeve_L' : 'Garment_UpperSleeve_R';
      upperSleeve.castShadow = true;
      shoulder.add(upperSleeve);
      outlineTargets.push(upperSleeve);
    }

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.265, 0);
    elbow.rotation.x = hints.pose === 'relaxed' ? -0.26 : -0.12;
    elbow.rotation.z = -side * 0.06;

    const forearm = new THREE.Mesh(
      buildSculptedLimbGeometry(
        0.037 * limbScale,
        0.034 * limbScale,
        0.025 * limbScale,
        0.25,
        'forearm',
        m,
        side
      ),
      skinMat
    );
    forearm.name = side === -1 ? 'Body_Forearm_L' : 'Body_Forearm_R';
    forearm.castShadow = true;
    elbow.add(forearm);
    outlineTargets.push(forearm);

    if (hasLongSleeve) {
      const foreSleeve = new THREE.Mesh(
        buildGarmentSleeveGeometry({
          topR: 0.037 * limbScale,
          midR: 0.034 * limbScale,
          botR: 0.025 * limbScale,
          limbLength: 0.25,
          garmentLength: 0.23,
          role: 'forearm',
          muscle: m,
          side,
          ease: sleeveEase * 0.9,
          hemFlare: hints.topStyle === 'coat' || hints.topStyle === 'jacket' ? 0.007 : 0.003,
          extraTop: 0.002,
          extraBot: 0.003,
        }),
        topMat
      );
      foreSleeve.name = side === -1 ? 'Garment_ForeSleeve_L' : 'Garment_ForeSleeve_R';
      foreSleeve.castShadow = true;
      elbow.add(foreSleeve);
      outlineTargets.push(foreSleeve);

      // Belted coat cuff strap near wrist
      if (hints.topStyle === 'coat') {
        const cuffStrap = new THREE.Mesh(
          new THREE.TorusGeometry(0.029 * limbScale + sleeveEase, 0.0045, 8, 18),
          accentMat
        );
        cuffStrap.rotation.x = Math.PI / 2;
        cuffStrap.position.set(0, -0.202, 0);
        elbow.add(cuffStrap);
      }
    }

    const handGroup = buildOrganicHandGroup(side, skinMat, limbScale, handOutlineMat);
    handGroup.position.set(0, -0.246, 0);
    // Natural slight outward wrist angle so all 4 separated fingers & thumb read clearly
    handGroup.rotation.y = side * 0.38;
    handGroup.rotation.x = 0.08;
    elbow.add(handGroup);

    // Held Equipment
    if (side === 1 && hints.equipmentType !== 'none') {
      if (hints.equipmentType === 'sword' || hints.equipmentType === 'staff') {
        const len = hints.equipmentType === 'staff' ? 1.38 : 0.74;
        const prop = new THREE.Mesh(
          new THREE.CylinderGeometry(
            hints.equipmentType === 'staff' ? 0.017 : 0.008,
            hints.equipmentType === 'staff' ? 0.017 : 0.02,
            len,
            12
          ),
          accentMat
        );
        prop.name = `Equipment_${hints.equipmentType}`;
        prop.position.set(0, -0.31, 0.2);
        prop.rotation.x = Math.PI / 2.2;
        prop.castShadow = true;
        elbow.add(prop);
        outlineTargets.push(prop);
      } else if (hints.equipmentType === 'bow') {
        const bow = new THREE.Mesh(
          new THREE.TorusGeometry(0.42, 0.014, 10, 24, Math.PI * 1.1),
          accentMat
        );
        bow.name = 'Equipment_Bow';
        bow.position.set(0, -0.31, 0.14);
        bow.rotation.y = Math.PI / 2;
        bow.rotation.z = -Math.PI * 0.55;
        elbow.add(bow);
      }
    }

    shoulder.add(elbow);
    charGroup.add(shoulder);
  }

  // Backpack / Wings
  if (hints.equipmentType === 'bag') {
    const bagShape = new THREE.Shape();
    bagShape.moveTo(-0.11, -0.14);
    bagShape.quadraticCurveTo(-0.12, 0.14, 0, 0.15);
    bagShape.quadraticCurveTo(0.12, 0.14, 0.11, -0.14);
    bagShape.closePath();
    const bagGeo = new THREE.ExtrudeGeometry(bagShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelSize: 0.014,
      bevelThickness: 0.014,
      bevelSegments: 3,
    });
    bagGeo.center();
    const bag = new THREE.Mesh(bagGeo, accentMat);
    bag.name = 'Equipment_Backpack';
    bag.position.set(0, hipBaseY + 0.29, -chestD - 0.082);
    bag.castShadow = true;
    charGroup.add(bag);
    outlineTargets.push(bag);
  }

  if (hints.hasWings) {
    for (const side of [-1, 1]) {
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0);
      wingShape.bezierCurveTo(side * 0.22, 0.25, side * 0.42, 0.28, side * 0.48, 0.16);
      wingShape.bezierCurveTo(side * 0.52, -0.06, side * 0.32, -0.25, side * 0.14, -0.35);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.016,
        bevelEnabled: true,
        bevelSize: 0.006,
        bevelThickness: 0.006,
      });
      const wing = new THREE.Mesh(wingGeo, accentMat);
      wing.name = side === -1 ? 'Accessory_Wing_L' : 'Accessory_Wing_R';
      wing.position.set(side * 0.075, hipBaseY + 0.36, -chestD - 0.04);
      wing.rotation.y = -side * 0.28;
      wing.castShadow = true;
      charGroup.add(wing);
    }
  }

  // Real 3D Skirt / Long Dress Layer
  if (hints.bottomStyle === 'skirt' || hints.bottomStyle === 'dress_long') {
    const skirtTMin = hints.bottomStyle === 'dress_long' ? -0.95 : -0.45;
    const skirtGeo = buildLayeredGarmentTorsoGeometry({
      tMin: skirtTMin,
      tMax: 0.25,
      shoulderW,
      chestD,
      waistW,
      hipW,
      gender: g,
      muscle: m,
      weight: w,
      ease: 0.014 + fitEase,
      wallThick: 0.006,
      frontOpenRad: 0,
      skirtFlare: 0.95,
      neckScoop: 0,
    });
    const skirt = new THREE.Mesh(
      skirtGeo,
      hints.bottomStyle === 'dress_long' ? topMat : bottomMat
    );
    skirt.name = 'Garment_Skirt';
    skirt.position.set(0, hipBaseY, 0);
    skirt.castShadow = true;
    charGroup.add(skirt);
    outlineTargets.push(skirt);
  }

  // 5) Anatomical Legs (skinMat) + Real 3D Pants / Tactical Cargo / Shorts + Footwear
  const legSpread = hints.pose === 'a_pose' ? 0.072 : 0.038;
  const wearsPants =
    hints.bottomStyle === 'pants' ||
    hints.bottomStyle === 'tactical' ||
    hints.bottomStyle === 'shorts';
  const wearsFullLegPants = hints.bottomStyle === 'pants' || hints.bottomStyle === 'tactical';
  const pantEase = 0.01 + fitEase * 0.85;

  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * (hipW * 0.52), hipBaseY - 0.03, 0);
    hip.rotation.z = side * legSpread;
    hip.rotation.y = side * 0.14;
    if (isSitting) {
      hip.rotation.x = -Math.PI / 2.2;
    }

    const thigh = new THREE.Mesh(
      buildSculptedLimbGeometry(
        0.07 * limbScale,
        0.062 * limbScale,
        0.048 * limbScale,
        0.42,
        'thigh',
        m,
        side
      ),
      skinMat
    );
    thigh.name = side === -1 ? 'Body_Thigh_L' : 'Body_Thigh_R';
    thigh.castShadow = true;
    hip.add(thigh);
    outlineTargets.push(thigh);

    if (wearsPants) {
      const thighLen = hints.bottomStyle === 'shorts' ? 0.27 : 0.415;
      const pantThigh = new THREE.Mesh(
        buildGarmentSleeveGeometry({
          topR: 0.07 * limbScale,
          midR: 0.062 * limbScale,
          botR: 0.048 * limbScale,
          limbLength: 0.42,
          garmentLength: thighLen,
          role: 'thigh',
          muscle: m,
          side,
          ease: pantEase,
          hemFlare: hints.bottomStyle === 'shorts' ? 0.008 : 0.004,
          extraTop: 0.003,
          extraBot: hints.bottomStyle === 'shorts' ? 0.006 : 0.003,
        }),
        bottomMat
      );
      pantThigh.name = side === -1 ? 'Garment_PantThigh_L' : 'Garment_PantThigh_R';
      pantThigh.castShadow = true;
      hip.add(pantThigh);
      outlineTargets.push(pantThigh);

      if (hints.bottomStyle === 'tactical') {
        const cargoPocket = new THREE.Mesh(
          new THREE.BoxGeometry(0.026, 0.125, 0.078),
          bottomMat
        );
        cargoPocket.name = side === -1 ? 'Garment_CargoPocket_L' : 'Garment_CargoPocket_R';
        cargoPocket.position.set(side * (0.062 * limbScale + pantEase), -0.22, 0.0);
        cargoPocket.castShadow = true;
        hip.add(cargoPocket);

        const strap = new THREE.Mesh(
          new THREE.TorusGeometry(0.058 * limbScale + pantEase, 0.006, 8, 20),
          accentMat
        );
        strap.rotation.x = Math.PI / 2;
        strap.position.set(0, -0.21, 0);
        hip.add(strap);
      }
    }

    const knee = new THREE.Group();
    knee.position.set(0, -0.415, 0);
    if (isSitting) {
      knee.rotation.x = Math.PI / 2.1;
    }

    const calf = new THREE.Mesh(
      buildSculptedLimbGeometry(
        0.05 * limbScale,
        0.054 * limbScale,
        0.034 * limbScale,
        0.41,
        'calf',
        m,
        side
      ),
      skinMat
    );
    calf.name = side === -1 ? 'Body_Calf_L' : 'Body_Calf_R';
    calf.castShadow = true;
    knee.add(calf);
    outlineTargets.push(calf);

    if (wearsFullLegPants) {
      const pantCalfLen = hints.shoesStyle === 'boots' ? 0.265 : 0.365;
      const pantCalf = new THREE.Mesh(
        buildGarmentSleeveGeometry({
          topR: 0.05 * limbScale,
          midR: 0.054 * limbScale,
          botR: 0.034 * limbScale,
          limbLength: 0.41,
          garmentLength: pantCalfLen,
          role: 'calf',
          muscle: m,
          side,
          ease: pantEase * 0.95,
          hemFlare: hints.shoesStyle === 'boots' ? 0.0 : 0.008,
          extraTop: 0.003,
          extraBot: hints.shoesStyle === 'boots' ? 0.004 : 0.011,
        }),
        bottomMat
      );
      pantCalf.name = side === -1 ? 'Garment_PantCalf_L' : 'Garment_PantCalf_R';
      pantCalf.castShadow = true;
      knee.add(pantCalf);
      outlineTargets.push(pantCalf);

      if (hints.bottomStyle === 'tactical') {
        const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.042 * limbScale, 14, 12), accentMat);
        kneePad.scale.set(0.95, 1.15, 0.55);
        kneePad.position.set(0, -0.02, 0.042 * limbScale + pantEase);
        knee.add(kneePad);
      }
    }

    const shoeMat = hints.shoesStyle === 'barefoot' ? skinMat : shoesMat;
    const soleMat = makeMat('#0D1015', { kind: 'leather', roughness: 0.92 });
    const footwear = buildOrganicFootwear(
      side,
      shoeMat,
      soleMat,
      accentMat,
      hints.shoesStyle === 'boots',
      hints.shoesStyle === 'barefoot',
      limbScale
    );
    footwear.group.name = side === -1 ? 'Garment_Footwear_L' : 'Garment_Footwear_R';
    knee.add(footwear.group);
    outlineTargets.push(footwear.outlineMesh);

    hip.add(knee);
    charGroup.add(hip);
  }

  // Inverted-Hull Ink Outlines in Noir/Arcane mode (clean crisp silhouette)
  if (outlineMat) {
    for (const mesh of outlineTargets) {
      addOutlineClone(mesh, outlineMat);
    }
  }

  // Ground cleanly at y = 0
  charGroup.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(charGroup);
  if (Number.isFinite(bbox.min.y)) {
    charGroup.position.y -= bbox.min.y;
  }

  root.add(charGroup);
  return root;
}

export const CharacterViewport = forwardRef<CharacterViewportHandle, CharacterViewportProps>(
  function CharacterViewport({ phenotype, hints, characterName, onExportPng, onExportSheet }, ref) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [shadingMode, setShadingMode] = useState<ShadingMode>('noir_toon');
    const [cameraPreset, setCameraPreset] = useState<CameraPreset>('threeQuarter');
    const [webglFailed, setWebglFailed] = useState(false);

    const sceneRef = useRef<THREE.Scene | null>(null);
    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const rigGroupRef = useRef<THREE.Group | null>(null);
    const requestRenderRef = useRef<() => void>(() => {});
    const targetCamPosRef = useRef<THREE.Vector3 | null>(null);
    const targetLookAtRef = useRef<THREE.Vector3 | null>(null);
    const maxAnisoRef = useRef<number>(1);

    useImperativeHandle(ref, () => ({
      capturePng: () => {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        if (!renderer || !scene || !camera) return null;
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const probeGl = document.createElement('canvas').getContext('webgl2');
      if (!probeGl) {
        setWebglFailed(true);
        return;
      }
      const debugExt = probeGl.getExtension('WEBGL_debug_renderer_info');
      const gpuName = String(
        probeGl.getParameter(debugExt ? debugExt.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER)
      );
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();
      const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuName);

      const width = container.clientWidth || 720;
      const height = container.clientHeight || 560;

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      rendererRef.current = renderer;
      maxAnisoRef.current = renderer.capabilities.getMaxAnisotropy();

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#131820');
      scene.fog = new THREE.Fog('#131820', 5.5, 16);
      sceneRef.current = scene;

      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
      camera.position.set(1.42, 1.32, 2.75);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 0.94, 0);
      controls.minDistance = 0.85;
      controls.maxDistance = 6.5;
      controls.maxPolarAngle = Math.PI * 0.52;
      controls.update();
      controlsRef.current = controls;

      // UUH Noir 3-Point Lighting: Warm Key + Cool Hemisphere Fill + Cyan/Amber Rim Light
      const hemiLight = new THREE.HemisphereLight('#DCEBFF', '#181C24', 0.7);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#FFF3E0', 1.85);
      keyLight.position.set(2.8, 4.2, 3.2);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 12;
      keyLight.shadow.camera.left = -2;
      keyLight.shadow.camera.right = 2;
      keyLight.shadow.camera.top = 2.5;
      keyLight.shadow.camera.bottom = -1;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      // Balanced neutral back-fill + gentle cool rim so back garment colors stay true
      const backFillLight = new THREE.DirectionalLight('#EEF4FF', 0.95);
      backFillLight.position.set(-2.4, 2.8, -3.0);
      scene.add(backFillLight);

      const rimLight = new THREE.DirectionalLight('#7DD3FC', 0.28);
      rimLight.position.set(-2.6, 2.2, -2.6);
      scene.add(rimLight);

      const grid = new THREE.GridHelper(10, 20, '#334155', '#1E293B');
      grid.position.y = 0.001;
      scene.add(grid);

      const shadowTex = createContactShadowTexture();
      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 1.4),
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        })
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.004;
      scene.add(shadowPlane);

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      const clock = new THREE.Clock();

      const afterDraw = (cb: () => void) => {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      };

      const requestRender = () => {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame(() => {
          renderDirty = false;
          const dt = Math.min(clock.getDelta(), 0.05);
          let needsAnotherFrame = false;

          if (targetCamPosRef.current && targetLookAtRef.current) {
            const lambda = 7;
            camera.position.x = THREE.MathUtils.damp(
              camera.position.x,
              targetCamPosRef.current.x,
              lambda,
              dt
            );
            camera.position.y = THREE.MathUtils.damp(
              camera.position.y,
              targetCamPosRef.current.y,
              lambda,
              dt
            );
            camera.position.z = THREE.MathUtils.damp(
              camera.position.z,
              targetCamPosRef.current.z,
              lambda,
              dt
            );
            controls.target.x = THREE.MathUtils.damp(
              controls.target.x,
              targetLookAtRef.current.x,
              lambda,
              dt
            );
            controls.target.y = THREE.MathUtils.damp(
              controls.target.y,
              targetLookAtRef.current.y,
              lambda,
              dt
            );
            controls.target.z = THREE.MathUtils.damp(
              controls.target.z,
              targetLookAtRef.current.z,
              lambda,
              dt
            );

            if (camera.position.distanceTo(targetCamPosRef.current) < 0.015) {
              targetCamPosRef.current = null;
              targetLookAtRef.current = null;
            } else {
              needsAnotherFrame = true;
            }
          }

          if (controls.update()) {
            needsAnotherFrame = true;
          }

          renderer.render(scene, camera);

          const done = () => {
            renderBusy = false;
            if (renderDirty || needsAnotherFrame) {
              requestRender();
            }
          };
          if (isSoftwareGl) afterDraw(done);
          else done();
        });
      };

      requestRenderRef.current = requestRender;

      controls.addEventListener('start', () => {
        targetCamPosRef.current = null;
        targetLookAtRef.current = null;
      });
      controls.addEventListener('change', requestRender);

      const handleResize = () => {
        if (!container) return;
        const w = container.clientWidth || 720;
        const h = container.clientHeight || 560;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      };

      const resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglFailed(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      requestRender();

      return () => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.dispose();
        if (rigGroupRef.current) {
          disposeGroup(rigGroupRef.current);
          scene.remove(rigGroupRef.current);
        }
        shadowTex.dispose();
        renderer.dispose();
      };
    }, []);

    useEffect(() => {
      const scene = sceneRef.current;
      if (!scene) return;
      if (rigGroupRef.current) {
        scene.remove(rigGroupRef.current);
        disposeGroup(rigGroupRef.current);
      }
      const nextRig = buildMakeHumanRig(phenotype, hints, shadingMode, maxAnisoRef.current);
      rigGroupRef.current = nextRig;
      scene.add(nextRig);
      requestRenderRef.current();
    }, [phenotype, hints, shadingMode]);

    const applyCameraPreset = (preset: CameraPreset) => {
      setCameraPreset(preset);
      const map: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
        front: { pos: [0, 1.15, 2.85], target: [0, 0.94, 0] },
        threeQuarter: { pos: [1.42, 1.32, 2.75], target: [0, 0.94, 0] },
        face: { pos: [0.16, 1.62, 0.88], target: [0, 1.54, 0] },
        back: { pos: [-0.9, 1.28, -2.7], target: [0, 0.94, 0] },
      };
      const cfg = map[preset];
      targetCamPosRef.current = new THREE.Vector3(...cfg.pos);
      targetLookAtRef.current = new THREE.Vector3(...cfg.target);
      requestRenderRef.current();
    };

    const handleDownloadRender = () => {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera) return;
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');
      if (onExportPng) {
        onExportPng(dataUrl);
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${characterName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_uuh_makehuman.png`;
        a.click();
      }
    };

    const handleDownloadSheet = () => {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera) return;
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');
      onExportSheet?.(dataUrl);
    };

    const handleExportGlb = () => {
      const rig = rigGroupRef.current;
      if (!rig) return;

      // Clone clean character mesh without outline hull duplicates for Blender/Godot import
      const exportGroup = new THREE.Group();
      exportGroup.name = characterName.replace(/\s+/g, '_');
      rig.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !obj.userData.isOutlineHull) {
          const clone = obj.clone();
          if (clone.material instanceof THREE.ShaderMaterial && clone.material.userData?.exportMat) {
            clone.material = clone.material.userData.exportMat;
          }
          obj.updateWorldMatrix(true, false);
          clone.applyMatrix4(obj.matrixWorld);
          clone.position.set(0, 0, 0);
          clone.rotation.set(0, 0, 0);
          clone.scale.set(1, 1, 1);
          clone.matrix.copy(obj.matrixWorld);
          clone.matrix.decompose(clone.position, clone.quaternion, clone.scale);
          exportGroup.add(clone);
        }
      });

      const exporter = new GLTFExporter();
      exporter.parse(
        exportGroup,
        (result) => {
          const blob =
            result instanceof ArrayBuffer
              ? new Blob([result], { type: 'model/gltf-binary' })
              : new Blob([JSON.stringify(result)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${characterName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_uuh.glb`;
          a.click();
          URL.revokeObjectURL(url);
        },
        (err) => {
          console.error('[GLTFExporter]', err);
        },
        { binary: true }
      );
    };

    return (
      <div className="relative w-full h-full min-h-[540px] rounded-xl border border-slate-800 bg-[#131820] overflow-hidden flex flex-col">
        <div className="z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800/80 bg-[#10151C]">
          <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
            <span className="font-medium text-slate-200 truncate">{characterName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-400 whitespace-nowrap">
              G:{phenotype.gender.toFixed(2)} A:{phenotype.age.toFixed(2)} M:{phenotype.muscle.toFixed(2)} W:{phenotype.weight.toFixed(2)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleExportGlb}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Exportar .GLB (Blender/Godot)
            </button>
            <button
              type="button"
              onClick={handleDownloadRender}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Baixar Render PNG
            </button>
            {onExportSheet && (
              <button
                type="button"
                onClick={handleDownloadSheet}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Exportar Ficha PNG
              </button>
            )}
          </div>
        </div>

        <div className="relative flex-1 w-full">
          <div ref={mountRef} className="w-full h-full min-h-[450px]" />

          {webglFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#131820]">
              <p className="text-sm font-medium text-slate-200">
                Contexto WebGL indisponível neste dispositivo.
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm">
                Os assets mapeados, o dossiê UUH e os scripts para Blender/Godot continuam disponíveis.
              </p>
            </div>
          )}

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-lg bg-[#0D1117]/95 border border-slate-800 shadow-lg max-w-[96%]">
            <div className="flex items-center gap-1 pr-2 border-r border-slate-800">
              {(
                [
                  ['front', 'Frente'],
                  ['threeQuarter', '3/4'],
                  ['face', 'Rosto'],
                  ['back', 'Costas'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyCameraPreset(key)}
                  className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cameraPreset === key
                      ? 'bg-slate-700 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  ['noir_toon', 'Wolf Noir'],
                  ['textured', 'PBR Pintado'],
                  ['clay', 'Argila MPFB'],
                  ['wireframe', 'Wireframe'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setShadingMode(mode)}
                  className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    shadingMode === mode
                      ? 'bg-amber-500/20 text-amber-300 font-medium border border-amber-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
);
