import * as THREE from 'three';

export interface ProceduralTextureSet {
  concreteAlbedo: THREE.CanvasTexture;
  concreteBump: THREE.CanvasTexture;
  terracottaAlbedo: THREE.CanvasTexture;
  terracottaBump: THREE.CanvasTexture;
  timberSoffitAlbedo: THREE.CanvasTexture;
  metalRoofAlbedo: THREE.CanvasTexture;
  metalRoofBump: THREE.CanvasTexture;
  plazaPavingAlbedo: THREE.CanvasTexture;
  plazaPavingBump: THREE.CanvasTexture;
  ballastAlbedo: THREE.CanvasTexture;
  asphaltAlbedo: THREE.CanvasTexture;
  stationSignTexture: THREE.CanvasTexture;
  departureBoardTexture: THREE.CanvasTexture;
  contactShadowTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  tex.needsUpdate = true;
  return tex;
}

// Deterministic pseudo-random helper so procedural textures never flicker
function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };

  // 1. Board-formed architectural concrete (albedo + bump)
  const [concC, concCtx] = makeCanvas(512, 512);
  const [concBC, concBCtx] = makeCanvas(512, 512);
  const rng1 = mulberry32(101);
  concCtx.fillStyle = '#9c9b96';
  concCtx.fillRect(0, 0, 512, 512);
  concBCtx.fillStyle = '#808080';
  concBCtx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 32) {
    const tone = 144 + Math.floor(rng1() * 18);
    concCtx.fillStyle = `rgb(${tone},${tone - 1},${tone - 4})`;
    concCtx.fillRect(0, y, 512, 31);
    concCtx.fillStyle = 'rgba(40,42,45,0.28)';
    concCtx.fillRect(0, y, 512, 1.5);

    const bTone = 120 + Math.floor(rng1() * 25);
    concBCtx.fillStyle = `rgb(${bTone},${bTone},${bTone})`;
    concBCtx.fillRect(0, y, 512, 31);
    concBCtx.fillStyle = '#303030';
    concBCtx.fillRect(0, y, 512, 2);

    // Formwork tie holes
    for (let x = 64; x < 512; x += 128) {
      concCtx.fillStyle = 'rgba(42,44,46,0.45)';
      concCtx.beginPath();
      concCtx.arc(x, y + 16, 2.5, 0, Math.PI * 2);
      concCtx.fill();
      concBCtx.fillStyle = '#1a1a1a';
      concBCtx.beginPath();
      concBCtx.arc(x, y + 16, 3, 0, Math.PI * 2);
      concBCtx.fill();
    }
  }
  for (let i = 0; i < 3500; i++) {
    const x = rng1() * 512;
    const y = rng1() * 512;
    const a = 0.04 + rng1() * 0.06;
    concCtx.fillStyle = rng1() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(30,30,30,${a})`;
    concCtx.fillRect(x, y, 2, 2);
  }
  const concreteAlbedo = track(configureTexture(concC, true, 4, 4, maxAnisotropy));
  const concreteBump = track(configureTexture(concBC, false, 4, 4, maxAnisotropy));

  // 2. Assam Terracotta Brick / Jaali Ceramic Cladding
  const [tcC, tcCtx] = makeCanvas(512, 512);
  const [tcBC, tcBCtx] = makeCanvas(512, 512);
  const rng2 = mulberry32(202);
  tcCtx.fillStyle = '#8b422a';
  tcCtx.fillRect(0, 0, 512, 512);
  tcBCtx.fillStyle = '#505050';
  tcBCtx.fillRect(0, 0, 512, 512);

  const brickH = 24;
  const brickW = 64;
  for (let row = 0; row < 512 / brickH; row++) {
    const offset = (row % 2) * (brickW / 2);
    for (let col = -1; col <= 512 / brickW + 1; col++) {
      const bx = col * brickW + offset;
      const by = row * brickH;
      const r = 158 + Math.floor(rng2() * 34);
      const g = 74 + Math.floor(rng2() * 20);
      const b = 48 + Math.floor(rng2() * 14);
      tcCtx.fillStyle = `rgb(${r},${g},${b})`;
      tcCtx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);

      const bump = 165 + Math.floor(rng2() * 50);
      tcBCtx.fillStyle = `rgb(${bump},${bump},${bump})`;
      tcBCtx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);
    }
  }
  const terracottaAlbedo = track(configureTexture(tcC, true, 5, 3, maxAnisotropy));
  const terracottaBump = track(configureTexture(tcBC, false, 5, 3, maxAnisotropy));

  // 3. Assamese Slatted Bamboo / Timber Soffit Ceiling
  const [timC, timCtx] = makeCanvas(512, 512);
  const rng3 = mulberry32(303);
  timCtx.fillStyle = '#4c3422';
  timCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 16) {
    const r = 158 + Math.floor(rng3() * 26);
    const g = 112 + Math.floor(rng3() * 20);
    const b = 70 + Math.floor(rng3() * 14);
    timCtx.fillStyle = `rgb(${r},${g},${b})`;
    timCtx.fillRect(x + 2, 0, 12, 512);
    // Subtle wood grain lines
    timCtx.fillStyle = 'rgba(65,42,20,0.16)';
    for (let gLine = 0; gLine < 3; gLine++) {
      timCtx.fillRect(x + 3 + rng3() * 9, 0, 1, 512);
    }
  }
  const timberSoffitAlbedo = track(configureTexture(timC, true, 12, 6, maxAnisotropy));

  // 4. Standing-Seam Architectural Steel / Zinc Roof
  const [mrC, mrCtx] = makeCanvas(512, 512);
  const [mrBC, mrBCtx] = makeCanvas(512, 512);
  mrCtx.fillStyle = '#c5cbd1';
  mrCtx.fillRect(0, 0, 512, 512);
  mrBCtx.fillStyle = '#808080';
  mrBCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 24) {
    const grad = mrCtx.createLinearGradient(x, 0, x + 24, 0);
    grad.addColorStop(0, '#a6aeb6');
    grad.addColorStop(0.12, '#dde2e7');
    grad.addColorStop(0.88, '#c5cbd1');
    grad.addColorStop(1, '#8c949c');
    mrCtx.fillStyle = grad;
    mrCtx.fillRect(x, 0, 24, 512);

    mrBCtx.fillStyle = '#f0f0f0';
    mrBCtx.fillRect(x, 0, 3, 512);
    mrBCtx.fillStyle = '#383838';
    mrBCtx.fillRect(x + 3, 0, 2, 512);
  }
  const metalRoofAlbedo = track(configureTexture(mrC, true, 18, 6, maxAnisotropy));
  const metalRoofBump = track(configureTexture(mrBC, false, 18, 6, maxAnisotropy));

  // 5. Architectural Stone Plaza Paving (Kota / Granite Grid)
  const [plC, plCtx] = makeCanvas(512, 512);
  const [plBC, plBCtx] = makeCanvas(512, 512);
  const rng4 = mulberry32(404);
  plCtx.fillStyle = '#73726e';
  plCtx.fillRect(0, 0, 512, 512);
  plBCtx.fillStyle = '#404040';
  plBCtx.fillRect(0, 0, 512, 512);
  const tile = 64;
  for (let y = 0; y < 512; y += tile) {
    for (let x = 0; x < 512; x += tile) {
      const base = 166 + Math.floor(rng4() * 22);
      const warm = Math.floor(rng4() * 8);
      plCtx.fillStyle = `rgb(${base + warm},${base + warm - 3},${base - 8})`;
      plCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      const bVal = 175 + Math.floor(rng4() * 25);
      plBCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      plBCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
    }
  }
  const plazaPavingAlbedo = track(configureTexture(plC, true, 18, 12, maxAnisotropy));
  const plazaPavingBump = track(configureTexture(plBC, false, 18, 12, maxAnisotropy));

  // 6. Crushed Stone Railway Ballast
  const [balC, balCtx] = makeCanvas(256, 256);
  const rng5 = mulberry32(505);
  balCtx.fillStyle = '#5c5854';
  balCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4800; i++) {
    const x = rng5() * 256;
    const y = rng5() * 256;
    const v = 64 + Math.floor(rng5() * 68);
    balCtx.fillStyle = `rgb(${v + 4},${v + 1},${v - 2})`;
    balCtx.fillRect(x, y, 2 + rng5() * 3, 2 + rng5() * 3);
  }
  const ballastAlbedo = track(configureTexture(balC, true, 36, 4, maxAnisotropy));

  // 7. Asphalt Road Surface
  const [aspC, aspCtx] = makeCanvas(256, 256);
  const rng6 = mulberry32(606);
  aspCtx.fillStyle = '#33363b';
  aspCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = rng6() * 256;
    const y = rng6() * 256;
    const v = 38 + Math.floor(rng6() * 32);
    aspCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    aspCtx.fillRect(x, y, 2, 2);
  }
  const asphaltAlbedo = track(configureTexture(aspC, true, 24, 6, maxAnisotropy));

  // 8. Multilingual Station Fascia Signage (English / Bengali-Assamese / Hindi)
  const [signC, signCtx] = makeCanvas(1024, 192);
  signCtx.fillStyle = '#1b1d21';
  signCtx.fillRect(0, 0, 1024, 192);
  // Subtle copper-terracotta architectural trim line
  signCtx.fillStyle = '#c96b43';
  signCtx.fillRect(28, 22, 968, 4);
  signCtx.fillRect(28, 166, 968, 4);
  signCtx.fillStyle = '#f3f4f6';
  signCtx.font = '700 62px "DM Sans", sans-serif';
  signCtx.textAlign = 'center';
  signCtx.textBaseline = 'middle';
  signCtx.fillText('SILCHAR  ·  SCL', 512, 78);
  signCtx.fillStyle = '#c5ccd4';
  signCtx.font = '500 28px "DM Sans", sans-serif';
  signCtx.fillText('শিলচর রেলওয়ে স্টেশন   |   सिलचर रेलवे स्टेशन   |   BARAK VALLEY', 512, 134);
  const stationSignTexture = track(configureTexture(signC, true, 1, 1, maxAnisotropy));
  stationSignTexture.wrapS = THREE.ClampToEdgeWrapping;
  stationSignTexture.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Concourse LED Train Information Board
  const [depC, depCtx] = makeCanvas(512, 256);
  depCtx.fillStyle = '#0e1116';
  depCtx.fillRect(0, 0, 512, 256);
  depCtx.fillStyle = '#1d2430';
  depCtx.fillRect(0, 0, 512, 42);
  depCtx.fillStyle = '#f59e0b';
  depCtx.font = '600 18px monospace';
  depCtx.fillText('SCL DEPARTURES · N.F. RAILWAY', 16, 27);
  const rows = [
    ['13176', 'KANCHANJUNGA EXP', 'PF 01', '07:45'],
    ['12508', 'ARONAI SUPERFAST', 'PF 02', '09:15'],
    ['15616', 'GUWAHATI EXPRESS', 'PF 03', '11:30'],
    ['14619', 'TRIPURA SUNDARI', 'PF 04', '14:20'],
    ['05659', 'AGARTALA DEMU', 'PF 02', '16:05'],
  ];
  rows.forEach((r, idx) => {
    const y = 76 + idx * 36;
    depCtx.fillStyle = idx % 2 === 0 ? '#141922' : '#10141c';
    depCtx.fillRect(8, y - 22, 496, 30);
    depCtx.fillStyle = '#fbbf24';
    depCtx.font = '500 16px monospace';
    depCtx.fillText(r[0], 18, y);
    depCtx.fillStyle = '#e5e7eb';
    depCtx.fillText(r[1], 95, y);
    depCtx.fillStyle = '#34d399';
    depCtx.fillText(r[2], 350, y);
    depCtx.fillStyle = '#f8fafc';
    depCtx.fillText(r[3], 435, y);
  });
  const departureBoardTexture = track(configureTexture(depC, true, 1, 1, maxAnisotropy));
  departureBoardTexture.wrapS = THREE.ClampToEdgeWrapping;
  departureBoardTexture.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Soft radial contact shadow decal
  const [shC, shCtx] = makeCanvas(256, 256);
  const rad = shCtx.createRadialGradient(128, 128, 16, 128, 128, 124);
  rad.addColorStop(0, 'rgba(0,0,0,0.52)');
  rad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  shCtx.fillStyle = rad;
  shCtx.fillRect(0, 0, 256, 256);
  const contactShadowTexture = track(configureTexture(shC, false, 1, 1, maxAnisotropy));
  contactShadowTexture.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowTexture.wrapT = THREE.ClampToEdgeWrapping;

  return {
    concreteAlbedo,
    concreteBump,
    terracottaAlbedo,
    terracottaBump,
    timberSoffitAlbedo,
    metalRoofAlbedo,
    metalRoofBump,
    plazaPavingAlbedo,
    plazaPavingBump,
    ballastAlbedo,
    asphaltAlbedo,
    stationSignTexture,
    departureBoardTexture,
    contactShadowTexture,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
