/**
 * The 3D book (home page).
 *
 * A room with a wall of books and a desk under a lamp. The camera goes to the
 * bookcase, the book leaves its shelf, shows its cover and travels to the desk;
 * there it opens on the first page of the PDF and the camera rises to a top
 * view where a spread reads at full size. A click on the right page turns it
 * forward, a click on the left page turns it back.
 *
 * Only two pages are ever drawn flat — the spread in view — plus the sheet that
 * is turning. The stacks under them are boxes whose height follows the reading
 * position, so 334 pages cost two textures and a few draw calls.
 *
 * Leaves: leaf 0 is the front cover (outside: the cover, inside: endpaper);
 * leaf i (1…N) carries PDF page 2i−1 on its front and 2i on its back. `turned`
 * counts the leaves lying on the left.
 */
import * as THREE from 'three';
import pages from '../data/libro-pages.json';

const root = document.getElementById('libro') as HTMLElement;
const canvas = document.getElementById('libro-canvas') as HTMLCanvasElement;
const base = document.documentElement.dataset.base ?? '';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const PAGE_COUNT: number = pages.count;
const LEAVES = Math.ceil(PAGE_COUNT / 2) + 1; // + the front cover
const W = 1; // page width, scene units
const H = W / pages.aspect; // page height
const BLOCK = 0.09; // thickness of the whole text block
const BOARD = 0.012; // thickness of a cover board
const OVERHANG = 0.014; // boards stand proud of the pages
const SEGMENTS = 40; // along the width of a turning sheet
const ENDPAPER = '#e9e2d3';
const PAPER_EDGE = '#efe8da';

const accent = root.dataset.accent ?? '#1e80ae';

// ── Renderer, scene, camera ──────────────────────────────────────────────────

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch {
  root.classList.add('no-webgl');
  throw new Error('WebGL no disponible');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxAniso = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.background = new THREE.Color('#120d0a');

const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80);

// Two moods: the dim room of the opening, where the lamp does the work, and the
// even light a page needs to be read. `setMood` goes from one to the other.
const ambient = new THREE.HemisphereLight('#fff4e0', '#3a2a1c', 1);
const fill = new THREE.DirectionalLight('#fff1dc', 0);
fill.position.set(1.6, 4.2, 1.8);
scene.add(ambient, fill);

/** The desk lamp: the only light aimed at the book. */
const lampLight = new THREE.SpotLight('#ffe2b4', 1, 0, 0.56, 0.7, 0);
lampLight.castShadow = true;
lampLight.shadow.mapSize.set(2048, 2048);
lampLight.shadow.camera.near = 0.6;
lampLight.shadow.camera.far = 14;
lampLight.shadow.bias = -0.0006;
lampLight.shadow.radius = 5;
scene.add(lampLight, lampLight.target);

/** The glow the shade lets out around it. */
const lampGlow = new THREE.PointLight('#ffc27a', 1, 9, 1.8);
scene.add(lampGlow);

/** A warm wash over the bookcase, from the ceiling. */
const shelfLight = new THREE.SpotLight('#ffdcb0', 4.2, 0, 0.9, 0.9, 0);
shelfLight.position.set(0, 11.5, 4);
shelfLight.target.position.set(0, 3, -12);
shelfLight.castShadow = true;
shelfLight.shadow.mapSize.set(2048, 2048);
shelfLight.shadow.camera.near = 4;
shelfLight.shadow.camera.far = 32;
shelfLight.shadow.bias = -0.0008;
shelfLight.shadow.radius = 3;
scene.add(shelfLight, shelfLight.target);

function setMood(reading: number) {
  const mix = (a: number, b: number) => a + (b - a) * reading;
  ambient.intensity = mix(0.95, 1.15);
  fill.intensity = mix(0.25, 1.5);
  shelfLight.intensity = mix(4.2, 0); // out of sight by then, and it would shade the page
  lampLight.intensity = mix(5.2, 0.45);
  lampGlow.intensity = mix(5, 0.25);
}

/** Repeatable randomness: the shelves look the same on every visit. */
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

// ── The table: procedural wood, no download ─────────────────────────────────

function woodTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  // Cheap 1D value noise, enough to wobble the grain.
  const rnd = Array.from({ length: 512 }, random);
  const noise = (t: number) => {
    const i = Math.floor(t);
    const f = t - i;
    const a = rnd[i & 511];
    const b = rnd[(i + 1) & 511];
    return a + (b - a) * f * f * (3 - 2 * f);
  };
  const planks = 5;
  const plankH = size / planks;
  // Fine streaks run the length of the plank: noise in y only, stretched in x.
  const streak = Array.from({ length: size }, (_, y) => noise(y * 0.9) * 0.6 + noise(y * 0.23) * 0.4);
  for (let y = 0; y < size; y += 1) {
    const plank = Math.floor(y / plankH);
    const local = y % plankH;
    const shade = 0.82 + rnd[plank * 7] * 0.28;
    const offset = rnd[plank * 13] * 400;
    for (let x = 0; x < size; x += 1) {
      // Growth rings: wide, low-contrast bands, bent by slow noise.
      const warp = noise((x + offset) / 160) * 26 + noise((x + offset) / 45) * 5;
      const ring = 0.5 + 0.5 * Math.sin((local + warp) * 0.11 + plank * 2.1);
      const fine = (streak[(y + Math.floor(noise((x + offset) / 300) * 6)) % size] - 0.5) * 0.12;
      let v = (0.7 + ring * 0.14 + fine) * shade;
      if (local < 2 || local > plankH - 2) v *= 0.5; // seam between planks
      const k = (y * size + x) * 4;
      img.data[k] = 148 * v + 20;
      img.data[k + 1] = 92 * v + 12;
      img.data[k + 2] = 54 * v + 8;
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 1.6);
  tex.anisotropy = maxAniso;
  return tex;
}

// A whole desk (a page is ~15 cm, so ~125 × 83 cm and 75 cm high). Its top is wide enough that no edge shows in the top view, even
// fully zoomed out and panned.
const DESK_W = 8.4;
const DESK_D = 5.6;
const DESK_H = 5;
const TOP_T = 0.24;
const woodMap = woodTexture();
// Same grain size as the old 14 × 14 tabletop (1.6 repeats across it).
const topMap = woodMap.clone();
topMap.repeat.set((DESK_D / 14) * 1.6, (DESK_W / 14) * 1.6);
const table = new THREE.Mesh(
  new THREE.PlaneGeometry(DESK_D, DESK_W),
  new THREE.MeshStandardMaterial({ map: topMap, roughness: 0.62, metalness: 0 }),
);
table.rotation.x = -Math.PI / 2;
table.rotation.z = Math.PI / 2; // grain runs across the book
table.receiveShadow = true;
scene.add(table);

const deskWood = new THREE.MeshStandardMaterial({ map: woodMap, color: '#9a8068', roughness: 0.7, metalness: 0 });
const deskBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), deskWood);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
};
// The slab under the top surface, the apron and four legs.
deskBox(DESK_W, TOP_T, DESK_D, 0, -TOP_T / 2 - 0.001, 0);
const LEG = 0.32;
const legX = DESK_W / 2 - 0.35;
const legZ = DESK_D / 2 - 0.35;
const legH = DESK_H - TOP_T;
for (const sx of [-1, 1]) for (const sz of [-1, 1]) deskBox(LEG, legH, LEG, sx * legX, -TOP_T - legH / 2, sz * legZ);
const APRON = 0.55;
for (const sz of [-1, 1]) deskBox(2 * legX, APRON, 0.1, 0, -TOP_T - APRON / 2, sz * (legZ + LEG / 2 - 0.05));
for (const sx of [-1, 1]) deskBox(0.1, APRON, 2 * legZ, sx * (legX + LEG / 2 - 0.05), -TOP_T - APRON / 2, 0);

// ── The room: floor, walls and a wall of books ──────────────────────────────

const ROOM_W = 32;
const ROOM_TOP = 13.4;
const WALL_Z = -12;
const FRONT_Z = 14; // the side walls stop here; the camera stands outside

const plane = (w: number, h: number, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.receiveShadow = true;
  scene.add(m);
  return m;
};
const floorMap = woodMap.clone();
floorMap.repeat.set(4, 4);
const floor = plane(60, 60, new THREE.MeshStandardMaterial({ map: floorMap, color: '#6d5644', roughness: 0.8 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -DESK_H;

const wallMat = new THREE.MeshStandardMaterial({ color: '#2f3a33', roughness: 0.95 });
const roomH = ROOM_TOP + DESK_H;
const wallY = (ROOM_TOP - DESK_H) / 2;
plane(ROOM_W, roomH, wallMat).position.set(0, wallY, WALL_Z);
for (const side of [-1, 1]) {
  const wall = plane(FRONT_Z - WALL_Z, roomH, wallMat);
  wall.position.set((side * ROOM_W) / 2, wallY, (FRONT_Z + WALL_Z) / 2);
  wall.rotation.y = (-side * Math.PI) / 2;
}

// The bookcase covers the back wall, floor to ceiling.
const COLS = 7;
const ROWS = 7;
const CASE_W = 30.8;
const CASE_D = 2;
const CELL_W = CASE_W / COLS;
const PLINTH = 0.6;
const CELL_H = (roomH - PLINTH - 0.5) / ROWS;
const SHELF_T = 0.14;
const CASE_FRONT = WALL_Z + CASE_D;
const shelfTop = (row: number) => -DESK_H + PLINTH + row * CELL_H + SHELF_T / 2;

const caseWood = new THREE.MeshStandardMaterial({ map: woodMap, color: '#7a5a44', roughness: 0.65 });
const caseBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), caseWood);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
};
const caseZ = WALL_Z + CASE_D / 2;
caseBox(CASE_W + 0.3, PLINTH, CASE_D + 0.2, 0, -DESK_H + PLINTH / 2, caseZ);
caseBox(CASE_W + 0.5, 0.5, CASE_D + 0.4, 0, ROOM_TOP - 0.25, caseZ); // cornice
for (let row = 0; row <= ROWS; row += 1) caseBox(CASE_W, SHELF_T, CASE_D, 0, -DESK_H + PLINTH + row * CELL_H, caseZ);
for (let col = 0; col <= COLS; col += 1) caseBox(0.2, roomH - 0.5, CASE_D + 0.08, -CASE_W / 2 + col * CELL_W, wallY - 0.25, caseZ);

// Where the book of the site waits, at eye level in the middle column.
const HOME_ROW = 3;
const HOME_X = 0.9;
const HOME_GAP = BOARD * 2 + BLOCK + 0.03;

/** A plain cloth or leather spine with its bands; the instance gives the colour. */
function spineTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const round = ctx.createLinearGradient(0, 0, 64, 0);
  round.addColorStop(0, '#8a8a8a');
  round.addColorStop(0.5, '#ffffff');
  round.addColorStop(1, '#8a8a8a');
  ctx.fillStyle = round;
  ctx.fillRect(0, 0, 64, 512);
  ctx.fillStyle = 'rgba(255, 214, 130, 0.9)';
  for (const y of [38, 48, 150, 452, 462]) ctx.fillRect(0, y, 64, 4);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, 60, 64, 84);
  ctx.fillStyle = 'rgba(255, 224, 160, 0.85)';
  for (const [y, w] of [[78, 40], [94, 32], [110, 40]]) ctx.fillRect((64 - w) / 2, y, w, 6); // a title, unreadable
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

{
  const CLOTH = ['#5b2a22', '#6e3b24', '#3f2a1f', '#7a5a34', '#2f4034', '#4a4a3a', '#8a6b45', '#54202a', '#3a3530', '#9a8560', '#6a2f1c', '#2d3338'];
  const books: Array<{ m: THREE.Matrix4; color: THREE.Color }> = [];
  const place = (w: number, h: number, d: number, x: number, y: number, tilt = 0) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, CASE_FRONT - 0.18 - random() * 0.14 - d / 2),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt),
      new THREE.Vector3(w, h, d),
    );
    const color = new THREE.Color(CLOTH[Math.floor(random() * CLOTH.length)]).multiplyScalar(0.8 + random() * 0.7);
    books.push({ m, color });
  };
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const y = shelfTop(row);
      const from = -CASE_W / 2 + col * CELL_W + 0.14;
      const to = from + CELL_W - 0.28;
      const home = row === HOME_ROW && HOME_X > from && HOME_X < to;
      const end = home ? to : to - (random() < 0.45 ? 0.3 + random() * 1.1 : 0);
      let x = from;
      // Books come in sets of similar height, as on a real shelf.
      let h = 1.4;
      let run = 0;
      while (x < end - 0.12) {
        if (run === 0) {
          run = 2 + Math.floor(random() * 6);
          h = 1.3 + random() * 0.62;
        }
        run -= 1;
        const w = Math.min(0.13 + random() * 0.24, end - x);
        if (home && x + w > HOME_X - HOME_GAP / 2 && x < HOME_X + HOME_GAP / 2) {
          x = HOME_X + HOME_GAP / 2;
          continue;
        }
        const tall = h + (random() - 0.5) * 0.08;
        place(w - 0.012, tall, 1 + random() * 0.3, x + w / 2, y + tall / 2);
        x += w;
      }
      // The last one leans on the rest where the shelf is not full.
      if (to - x > 0.75) {
        const tilt = 0.24;
        place(0.2, 1.45, 1.1, x + 0.1 + 0.725 * Math.sin(tilt) + 0.02, y + 0.725 * Math.cos(tilt) + 0.1 * Math.sin(tilt), tilt);
      }
    }
  }
  const plain = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const spineMat = new THREE.MeshStandardMaterial({ map: spineTexture(), roughness: 0.6 });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), [plain, plain, plain, plain, spineMat, plain], books.length);
  books.forEach(({ m, color }, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, color);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

// ── The lamp, at the back left of the desk, out of the reading view ─────────

{
  const brass = new THREE.MeshStandardMaterial({ color: '#b08a4a', roughness: 0.35, metalness: 0.75 });
  const head = new THREE.Vector3(-2.35, 2.55, -1.35);
  const aim = new THREE.Vector3(0, 0, 0).sub(head).normalize();

  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 40), brass);
  foot.position.set(-3.15, 0.04, -1.9);
  const neck = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.15, 0.06, -1.9),
    new THREE.Vector3(-3.2, 1.7, -1.93),
    new THREE.Vector3(-2.95, 2.75, -1.75),
    head.clone().addScaledVector(aim, -0.3),
  ]);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(neck, 40, 0.045, 12), brass);
  foot.castShadow = stem.castShadow = true;

  const shade = new THREE.Group();
  const cone = new THREE.CylinderGeometry(0.16, 0.52, 0.56, 48, 1, true);
  const outside = new THREE.Mesh(cone, new THREE.MeshStandardMaterial({ color: '#2c6650', roughness: 0.35, metalness: 0.2 }));
  const inside = new THREE.Mesh(
    cone,
    new THREE.MeshStandardMaterial({ color: '#fff0d0', emissive: '#ffc676', emissiveIntensity: 0.55, side: THREE.BackSide }),
  );
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 32), brass);
  cap.position.y = 0.3;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), new THREE.MeshBasicMaterial({ color: '#fffaf0', toneMapped: false }));
  bulb.position.y = -0.08;
  shade.add(outside, inside, cap, bulb);
  shade.position.copy(head);
  shade.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), aim);
  scene.add(foot, stem, shade);

  lampLight.position.copy(head);
  lampGlow.position.copy(head).addScaledVector(aim, 0.5);
}

// ── The cover, drawn from the site's own cover ──────────────────────────────

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

async function coverTexture(): Promise<THREE.CanvasTexture> {
  const cw = 1200;
  const ch = Math.round(cw / pages.aspect);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d')!;
  const [photo, logo] = await Promise.all([
    loadImage(root.dataset.cover!),
    loadImage(root.dataset.logo!).catch(() => null),
    document.fonts.load('700 80px Oswald'),
    document.fonts.load('600 40px Oswald'),
    document.fonts.load('italic 600 30px "Source Sans 3 Variable"'),
  ]);

  // The photograph, cropped to fill the board like `object-fit: cover`.
  const s = Math.max(cw / photo.width, ch / photo.height);
  const pw = photo.width * s;
  const ph = photo.height * s;
  ctx.drawImage(photo, (cw - pw) / 2, (ch - ph) / 2, pw, ph);

  // The same veil as the landing (book.css, .landing::before).
  const veil = ctx.createLinearGradient(0, 0, cw, ch * 0.3);
  veil.addColorStop(0, 'rgba(38,41,44,0.88)');
  veil.addColorStop(0.45, 'rgba(38,41,44,0.74)');
  veil.addColorStop(1, 'rgba(38,41,44,0.64)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, cw, ch);

  const pad = cw * 0.09;
  let y = ch * 0.2;
  if (logo) {
    const lw = cw * 0.3;
    const lh = (logo.height / logo.width) * lw;
    ctx.drawImage(logo, pad, y, lw, lh);
    y += lh + ch * 0.05;
  }

  // Title lines on the house band (cpm.css, .hl).
  const band = (text: string, size: number) => {
    ctx.font = `700 ${size}px Oswald`;
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(text);
    const bx = size * 0.28;
    ctx.fillStyle = accent;
    ctx.fillRect(pad - bx, y - size * 0.98, m.width + 2 * bx, size * 1.22);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, pad, y);
    y += size * 1.42;
  };
  const words = (root.dataset.title ?? '').toUpperCase().split(' ');
  // Two balanced lines, like `text-wrap: balance` on the landing.
  const cut = Math.ceil(words.length / 2);
  const titleSize = cw * 0.082;
  y += titleSize;
  band(words.slice(0, cut).join(' '), titleSize);
  band(words.slice(cut).join(' '), titleSize);
  band((root.dataset.volume ?? '').toUpperCase(), titleSize);

  y += ch * 0.025;
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${cw * 0.05}px Oswald`;
  ctx.fillText((root.dataset.subtitle ?? '').toUpperCase(), pad, y);
  y += cw * 0.055;
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = `italic 600 ${cw * 0.026}px "Source Sans 3 Variable", sans-serif`;
  ctx.fillText(root.dataset.kicker ?? '', pad, y);

  // The author, at the foot, with the publisher under it.
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${cw * 0.046}px Oswald`;
  ctx.fillText((root.dataset.author ?? '').toUpperCase(), pad, ch - pad * 1.55);
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = `600 ${cw * 0.022}px "Source Sans 3 Variable", sans-serif`;
  ctx.fillText(root.dataset.publisher ?? '', pad, ch - pad * 1.05);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// ── Page textures, loaded around the reading position ───────────────────────

const loader = new THREE.TextureLoader();
const cache = new Map<number, Promise<THREE.Texture>>();
const pageUrl = (n: number) => `${base}/img/libro/${pages.files[n - 1]}`;

function pageTexture(n: number): Promise<THREE.Texture> {
  let t = cache.get(n);
  if (!t) {
    t = loader.loadAsync(pageUrl(n)).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      return tex;
    });
    cache.set(n, t);
  }
  return t;
}

/** Keeps a few spreads either side warm and frees the rest. */
function prefetch(turned: number) {
  const first = Math.max(1, 2 * (turned - 3) - 1);
  const last = Math.min(PAGE_COUNT, 2 * (turned + 3));
  for (let n = first; n <= last; n += 1) pageTexture(n);
  for (const [n, t] of cache) {
    if (n < first - 4 || n > last + 4) {
      t.then((tex) => {
        tex.dispose();
        mirrors.get(tex)?.dispose();
        mirrors.delete(tex);
      });
      cache.delete(n);
    }
  }
}

/** What a face shows: a PDF page, the cover, or endpaper. */
type Face = { page: number } | { cover: true } | { endpaper: true };
const frontOf = (leaf: number): Face => (leaf === 0 ? { cover: true } : leaf < LEAVES && 2 * leaf - 1 <= PAGE_COUNT ? { page: 2 * leaf - 1 } : { endpaper: true });
const backOf = (leaf: number): Face => (leaf === 0 ? { endpaper: true } : 2 * leaf <= PAGE_COUNT ? { page: 2 * leaf } : { endpaper: true });

let coverTex: THREE.Texture | null = null;

/** Paints a face onto a material; a back face is mirrored so it reads from above. */
function paint(mat: THREE.MeshStandardMaterial, face: Face, mirrored: boolean) {
  const token = Symbol();
  (mat.userData as { token?: symbol }).token = token;
  const apply = (tex: THREE.Texture | null, color: string) => {
    if ((mat.userData as { token?: symbol }).token !== token) return; // a later paint won
    if (tex) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.x = mirrored ? -1 : 1;
      tex.offset.x = mirrored ? 1 : 0;
    }
    mat.map = tex;
    mat.color.set(color);
    mat.needsUpdate = true;
  };
  if ('cover' in face) apply(coverTex, '#ffffff');
  else if ('endpaper' in face) apply(null, ENDPAPER);
  else {
    apply(null, '#ffffff'); // blank paper until the image arrives
    pageTexture(face.page).then((tex) => {
      // One texture may sit on a front and a back at once: clone for the mirror.
      apply(mirrored ? cloneMirrored(tex) : tex, '#ffffff');
    });
  }
}
const mirrors = new WeakMap<THREE.Texture, THREE.Texture>();
function cloneMirrored(tex: THREE.Texture): THREE.Texture {
  let m = mirrors.get(tex);
  if (!m) {
    m = tex.clone();
    m.needsUpdate = true;
    mirrors.set(tex, m);
  }
  return m;
}

// ── Geometry ────────────────────────────────────────────────────────────────

/** A sheet hinged on the spine (x = 0), width along +x, height along z. */
function sheetGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((SEGMENTS + 1) * 2 * 3);
  const uv = new Float32Array((SEGMENTS + 1) * 2 * 2);
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i += 1) {
    const u = i / SEGMENTS;
    // row 0: top of the page (−z), row 1: foot (+z)
    uv.set([u, 1, u, 0], i * 4);
    if (i < SEGMENTS) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      index.push(a, b, c, c, b, d);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/**
 * Lays the sheet out for a turn angle θ (0 = flat on the right, π = flat on the
 * left). The free edge lags the spine, so the sheet curls as it travels.
 */
function bendSheet(g: THREE.BufferGeometry, theta: number, lift: number, curl: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const step = W / SEGMENTS;
  let x = 0;
  let y = lift;
  for (let i = 0; i <= SEGMENTS; i += 1) {
    pos.setXYZ(i * 2, x, y, -H / 2);
    pos.setXYZ(i * 2 + 1, x, y, H / 2);
    const u = (i + 0.5) / SEGMENTS;
    const phi = theta + curl * Math.sin(theta) * u * u;
    x += Math.cos(phi) * step;
    y += Math.sin(phi) * step;
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
}

// Not tone-mapped: the page has to read as white paper, not as grey.
const paperMat = () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0, toneMapped: false });

function makeSheet() {
  const geometry = sheetGeometry();
  const front = paperMat();
  const back = paperMat();
  back.side = THREE.BackSide;
  const group = new THREE.Group();
  const f = new THREE.Mesh(geometry, front);
  const b = new THREE.Mesh(geometry, back);
  f.castShadow = b.castShadow = true;
  f.receiveShadow = true;
  group.add(f, b);
  return { group, geometry, front, back, frontMesh: f };
}

/**
 * What moves the book around the room: it turns about the centre of the closed
 * book. Resting on the desk it adds nothing, so all the reading code can go on
 * placing `book` as if it lay directly on the table.
 */
const THICK = BOARD * 2 + BLOCK;
const carrier = new THREE.Group();
carrier.rotation.order = 'YXZ';
scene.add(carrier);
const book = new THREE.Group();
book.position.y = -THICK / 2;
carrier.add(book);

const edgeMat = new THREE.MeshStandardMaterial({ color: PAPER_EDGE, roughness: 0.95 });
const boardMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 });

const box = (mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m.castShadow = m.receiveShadow = true;
  book.add(m);
  return m;
};
const backBoard = box(boardMat);
const frontBoard = box(boardMat); // under the left stack once the cover is open
const rightBlock = box(edgeMat);
const leftBlock = box(edgeMat);
const spine = box(boardMat);
/** The title on the spine, which is all the shelf shows of the book. */
const spineFace = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 });
spine.material = [boardMat, spineFace, boardMat, boardMat, boardMat, boardMat];
async function paintSpine() {
  await document.fonts.load('700 60px Oswald');
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = Math.round((c.width * THICK) / (H + 2 * OVERHANG));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${c.height * 0.62}px Oswald`;
  ctx.fillText((root.dataset.title ?? '').toUpperCase(), 70, c.height * 0.54);
  ctx.textAlign = 'right';
  ctx.fillText((root.dataset.volume ?? '').toUpperCase(), c.width - 70, c.height * 0.54);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  spineFace.map = tex;
  spineFace.color.set('#ffffff');
  spineFace.needsUpdate = true;
}

/** The two pages lying flat — the spread being read. */
const right = makeSheet();
const left = makeSheet();
const turning = makeSheet();
book.add(right.group, left.group, turning.group);
bendSheet(right.geometry, 0, 0, 0);
bendSheet(left.geometry, Math.PI, 0, 0);
turning.group.visible = false;

const blockOf = (leaves: number) => (Math.max(0, leaves) / (LEAVES - 1)) * BLOCK;

function placeBlocks(leftLeaves: number, rightLeaves: number, coverOpen: boolean, closed = false) {
  const hl = blockOf(leftLeaves);
  const hr = blockOf(rightLeaves);
  const bw = W + OVERHANG;
  const bh = H + 2 * OVERHANG;
  backBoard.scale.set(bw, BOARD, bh);
  backBoard.position.set(bw / 2, BOARD / 2, 0);
  // Closed, the front board lies on top of the pages, under the cover's art.
  frontBoard.visible = coverOpen || closed;
  frontBoard.scale.set(bw, BOARD, bh);
  frontBoard.position.set(closed ? bw / 2 : -bw / 2, closed ? BOARD * 1.5 + BLOCK : BOARD / 2, 0);
  rightBlock.visible = hr > 0.0005;
  rightBlock.scale.set(W, Math.max(hr, 0.0005), H);
  rightBlock.position.set(W / 2, BOARD + hr / 2, 0);
  leftBlock.visible = hl > 0.0005;
  leftBlock.scale.set(W, Math.max(hl, 0.0005), H);
  leftBlock.position.set(-W / 2, BOARD + hl / 2, 0);
  const sh = BOARD * 2 + BLOCK;
  spine.scale.set(0.02, coverOpen ? BOARD * 1.4 : sh, bh);
  spine.position.set(-0.01, coverOpen ? BOARD * 0.7 : sh / 2, 0);
  return { hl, hr };
}

// ── State ───────────────────────────────────────────────────────────────────

let turned = 0; // leaves on the left; 0 = closed
let busy = false;
let opened = false;

const pageLabel = document.getElementById('libro-page')!;

/** Paper leaves in each stack, the visible pages included. */
const leftLeaves = () => Math.max(turned - 1, 0);
const rightLeaves = () => LEAVES - 1 - leftLeaves();

function layout() {
  const coverOpen = turned > 0;
  const { hl, hr } = placeBlocks(leftLeaves(), rightLeaves(), coverOpen, !coverOpen);
  // Closed: the cover lies on top of the whole block.
  right.group.position.y = coverOpen ? BOARD + hr + 0.001 : BOARD * 2 + BLOCK + 0.001;
  left.group.position.y = BOARD + hl + 0.001;
  left.group.visible = coverOpen;
  paint(right.front, frontOf(turned), false);
  if (coverOpen) paint(left.back, backOf(turned - 1), true);
  prefetch(turned);
  updateLabel();
}

function updateLabel() {
  const faces = portrait()
    ? [focusSide === -1 ? (turned > 0 ? backOf(turned - 1) : null) : frontOf(turned)] // one page in view
    : [turned > 0 ? backOf(turned - 1) : null, frontOf(turned)];
  const shown = faces.filter((f): f is { page: number } => !!f && 'page' in f).map((f) => f.page);
  pageLabel.textContent =
    turned === 0 ? 'Tapa' : shown.length === 2 ? `págs. ${shown[0]}–${shown[1]} de ${PAGE_COUNT}` : shown.length ? `pág. ${shown[0]} de ${PAGE_COUNT}` : 'Contratapa';
  // In portrait, the left page of the last spread can still move on to the right one.
  const canForward = turned < LEAVES || (portrait() && focusSide === -1);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-libro="prev"]')) b.disabled = turned <= 1;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-libro="next"]')) b.disabled = !canForward;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Set when the reader skips the opening: every movement ends at once. */
let skipping = false;

function tween(ms: number, step: (k: number) => void): Promise<void> {
  if (reduceMotion) ms = Math.min(ms, 1);
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = skipping ? 1 : Math.min(1, Math.max(0, now - t0) / ms);
      step(ease(k));
      if (k < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}

const pause = (ms: number) => tween(ms, () => {});

/** Turns one leaf: forward (right → left) or back (left → right). */
async function turn(dir: 1 | -1, ms = 900) {
  if (busy) return;
  const leaf = dir === 1 ? turned : turned - 1;
  if (leaf < 0 || leaf >= LEAVES || (dir === -1 && turned <= 1)) return;
  busy = true;

  paint(turning.front, frontOf(leaf), false);
  paint(turning.back, backOf(leaf), true);
  const startY = right.group.position.y;
  const fromLeft = left.group.position.y;

  // The page under the turning leaf is uncovered at once.
  if (dir === 1) {
    turned += 1;
    const keepLeft = turned - 2;
    if (keepLeft >= 0) paint(left.back, backOf(keepLeft), true);
    left.group.visible = keepLeft >= 0;
    paint(right.front, frontOf(turned), false);
    // While the cover turns, the board travelling is the cover itself.
    placeBlocks(turned - 2, LEAVES - turned, leaf > 0);
    right.group.position.y = BOARD + blockOf(LEAVES - turned) + 0.001;
  } else {
    turned -= 1;
    paint(left.back, backOf(turned - 1), true);
    left.group.visible = turned > 0;
    left.group.position.y = BOARD + blockOf(turned - 1) + 0.001;
    placeBlocks(turned - 1, LEAVES - 1 - turned, turned > 0);
  }
  updateLabel();

  turning.group.visible = true;
  const y0 = dir === 1 ? startY : fromLeft;
  const y1 = dir === 1 ? BOARD + blockOf(turned - 1) + 0.002 : BOARD + blockOf(LEAVES - 1 - turned) + 0.002;
  const isCover = leaf === 0;
  await tween(isCover ? ms * 1.6 : ms, (k) => {
    const theta = dir === 1 ? k * Math.PI : (1 - k) * Math.PI;
    const curl = isCover ? 0 : dir === 1 ? -0.9 : 0.9;
    bendSheet(turning.geometry, theta, 0, curl);
    turning.group.position.y = y0 + (y1 - y0) * k;
  });
  turning.group.visible = false;
  busy = false;
  layout();
}

// ── Camera ──────────────────────────────────────────────────────────────────

const look = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/** Distance at which a w × h rectangle fills the view with a margin. */
function fit(w: number, h: number) {
  const v = THREE.MathUtils.degToRad(camera.fov) / 2;
  return Math.max((h * 1.12) / 2 / Math.tan(v), (w * 1.08) / 2 / (Math.tan(v) * camera.aspect));
}

const portrait = () => camera.aspect < 0.9;
let focusSide: -1 | 1 = 1; // in portrait one page fills the view

// Wheel zoom: < 1 brings the camera closer. `pan` shifts the top view on the
// table so the zoom goes towards the point under the cursor.
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 1.8;
let zoom = 1;
const pan = new THREE.Vector2(); // x, z

function topView() {
  const single = portrait();
  const d = fit(single ? W : 2 * W, H) * zoom;
  const cx = (single ? (focusSide * W) / 2 : 0) + pan.x;
  return {
    pos: new THREE.Vector3(cx, d + BLOCK, pan.y + 0.0001),
    target: new THREE.Vector3(cx, BLOCK / 2, pan.y),
    up: new THREE.Vector3(0, 0, -1),
  };
}
function coverView() {
  const d = fit(W, H) * (portrait() ? 1.25 : 1.05);
  return {
    // The closed book is centred on the origin (book.position.x = −W/2).
    pos: new THREE.Vector3(0.35, d * 0.55, d * 0.75),
    target: new THREE.Vector3(0, BLOCK, 0.05),
    up: new THREE.Vector3(0, 1, 0),
  };
}

/** The establishing shot: the desk under its lamp and the books behind it. */
function roomView() {
  const s = Math.max(1, (1.6 / camera.aspect) ** 0.45); // step back on narrow screens
  return {
    pos: new THREE.Vector3(4.6 * s, 4.6 * s, 17 * s),
    target: new THREE.Vector3(0, 1.1, -5),
    up: new THREE.Vector3(0, 1, 0),
  };
}

/** The book's centre in its place on the shelf, spine out. */
const HOME = new THREE.Vector3(HOME_X, shelfTop(HOME_ROW) + H / 2 + OVERHANG, CASE_FRONT - 0.12 - W / 2);
/** Where it stops to show its cover. */
const HELD = new THREE.Vector3(HOME_X, HOME.y + 0.1, CASE_FRONT + 1.5);

/** In front of the shelf, close enough to read the spine. */
function shelfView() {
  const d = Math.min(8, fit(W * 1.7, H * 1.7));
  return {
    pos: new THREE.Vector3(HOME_X + 0.7, HOME.y + 0.35, HELD.z + d),
    target: new THREE.Vector3(HOME_X, HOME.y, HOME.z),
    up: new THREE.Vector3(0, 1, 0),
  };
}

type View = ReturnType<typeof topView>;
function setView(v: View) {
  camera.position.copy(v.pos);
  look.copy(v.target);
  up.copy(v.up);
}
/** Once the book is open the camera eases towards the top view every frame. */
let follow = false;

function moveCamera(to: View, ms: number) {
  // Past the opening, the follow loop does the easing (and keeps the zoom).
  if (follow) return Promise.resolve();
  const p0 = camera.position.clone();
  const t0 = look.clone();
  const u0 = up.clone();
  return tween(ms, (k) => {
    camera.position.lerpVectors(p0, to.pos, k);
    look.lerpVectors(t0, to.target, k);
    up.lerpVectors(u0, to.up, k).normalize();
  });
}

/** A smooth curve through a few points. */
const path = (...points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, false, 'centripetal');

/** From the whole room to the shelf, over the desk. */
function goToShelf(ms: number) {
  const from = roomView();
  const to = shelfView();
  const over = new THREE.Vector3(2.6, 4.3, (from.pos.z + to.pos.z) / 2);
  const pos = path(from.pos, over, to.pos);
  return tween(ms, (k) => {
    pos.getPoint(k, camera.position);
    look.lerpVectors(from.target, to.target, k);
  });
}

/** The book slides off the shelf and turns to show its cover. */
async function takeBook() {
  const out = HOME.clone().setZ(HELD.z);
  await tween(1200, (k) => carrier.position.lerpVectors(HOME, out, k));
  const look0 = look.clone();
  await tween(1300, (k) => {
    carrier.position.lerpVectors(out, HELD, k);
    carrier.rotation.y = (Math.PI / 2) * (1 - k);
    look.lerpVectors(look0, HELD, k);
  });
}

/** The camera backs away to the desk with the book after it, and it lies down. */
function bringToDesk(ms: number) {
  const rest = new THREE.Vector3(0, THICK / 2, 0);
  const end = coverView();
  const bookPath = path(HELD, new THREE.Vector3(0.6, 3.5, -5), new THREE.Vector3(0.1, 1.5, -0.9), rest);
  const camPath = path(camera.position.clone(), new THREE.Vector3(1.6, 4.4, Math.max(1.5, end.pos.z)), end.pos);
  return tween(ms, (k) => {
    bookPath.getPoint(k, carrier.position);
    carrier.rotation.x = (Math.PI / 2) * (1 - THREE.MathUtils.smoothstep(k, 0.35, 1));
    camPath.getPoint(k, camera.position);
    // Eyes on the book all the way, settling on the framing of the cover.
    look.lerpVectors(carrier.position, end.target, THREE.MathUtils.smoothstep(k, 0.6, 1));
  });
}

// ── Input ───────────────────────────────────────────────────────────────────

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// Clicks made during a turn are kept (a few), so quick clicks leaf through.
const queue: Array<() => Promise<unknown>> = [];
function enqueue(action: () => Promise<unknown>) {
  if (!opened) return;
  if (queue.length < 4) queue.push(action);
  if (queue.length === 1) drain();
}
async function drain() {
  while (queue.length) {
    await queue[0]();
    queue.shift();
  }
}

function focus(side: -1 | 1) {
  focusSide = side;
  updateLabel();
  return moveCamera(topView(), 450);
}

async function forward() {
  if (busy) return;
  if (portrait() && focusSide === -1) return focus(1);
  const before = turned;
  await turn(1);
  if (portrait() && turned !== before) focus(-1);
}
async function backward() {
  if (busy) return;
  if (portrait() && focusSide === 1 && turned > 1) return focus(-1);
  const before = turned;
  await turn(-1);
  if (portrait() && turned !== before) focus(1);
}

canvas.addEventListener('click', (e) => {
  if (!opened) return;
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  const hits = ray.intersectObjects([right.frontMesh, left.group.children[1], rightBlock, leftBlock], false);
  if (!hits.length) return;
  const x = hits[0].point.x - book.position.x;
  enqueue(x >= 0 ? forward : backward);
});
canvas.addEventListener('pointermove', (e) => {
  if (!opened) return;
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(pointer, camera);
  canvas.style.cursor = ray.intersectObjects([right.frontMesh, left.group.children[1]], false).length ? 'pointer' : '';
});
// Zoom towards the point of the table under the cursor.
const tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BLOCK / 2);
const hit = new THREE.Vector3();
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!opened) return;
    e.preventDefault();
    // Lines (Firefox) and pages are scaled to pixels so every device steps alike.
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const next = THREE.MathUtils.clamp(zoom * Math.exp(dy * 0.0015), ZOOM_MIN, ZOOM_MAX);
    if (next === zoom) return;
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const v = topView();
    if (ray.ray.intersectPlane(tablePlane, hit)) {
      // Keep the point under the cursor where it is while the distance changes.
      const k = next / zoom;
      pan.x += (hit.x - v.target.x) * (1 - k);
      pan.y += (hit.z - v.target.z) * (1 - k);
    }
    zoom = next;
    // Back at the full view or beyond, the book returns to the centre.
    if (zoom >= 1) pan.multiplyScalar(Math.max(0, (ZOOM_MAX - zoom) / (ZOOM_MAX - 1)) * 0.5);
    pan.x = THREE.MathUtils.clamp(pan.x, -W, W);
    pan.y = THREE.MathUtils.clamp(pan.y, -H / 2, H / 2);
  },
  { passive: false },
);

for (const b of document.querySelectorAll('[data-libro="next"]')) b.addEventListener('click', () => enqueue(forward));
for (const b of document.querySelectorAll('[data-libro="prev"]')) b.addEventListener('click', () => enqueue(backward));
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
    e.preventDefault();
    enqueue(forward);
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault();
    enqueue(backward);
  } else if (e.key === '0') {
    zoom = 1;
    pan.set(0, 0);
  }
});

// ── Frame loop and resize ───────────────────────────────────────────────────

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
let lastAspect = 0;
new ResizeObserver(() => {
  resize();
  if (opened && !busy && Math.abs(camera.aspect - lastAspect) > 0.01) setView(topView());
  lastAspect = camera.aspect;
}).observe(canvas);
resize();

if (import.meta.env.DEV) Object.assign(window, { __libro: { camera, scene, renderer, book, carrier, look } });

renderer.setAnimationLoop(() => {
  if (follow) {
    const v = topView();
    const k = reduceMotion ? 1 : 0.16;
    camera.position.lerp(v.pos, k);
    look.lerp(v.target, k);
    up.copy(v.up);
  }
  camera.up.copy(up);
  camera.lookAt(look);
  renderer.render(scene, camera);
});

// ── The opening sequence ────────────────────────────────────────────────────

// Closed, the book is centred on its cover; open, on its spine.
book.position.x = -W / 2;
carrier.position.copy(HOME);
carrier.rotation.set(Math.PI / 2, Math.PI / 2, 0); // upright, spine to the room
setMood(0);
layout();
setView(roomView());

const skip = document.getElementById('libro-skip')!;
skip.addEventListener('click', () => {
  skipping = true;
});

Promise.all([
  coverTexture().then(
    (tex) => {
      coverTex = tex;
      layout();
    },
    () => {}, // a plain cover is better than no book
  ),
  paintSpine().catch(() => {}),
]).then(async () => {
  root.classList.add('is-ready');
  pageTexture(1);
  // The room, the shelf, the book in front of the camera, and the desk…
  await pause(1300);
  await goToShelf(4200);
  await pause(300);
  await takeBook();
  await pause(700);
  await bringToDesk(3600);
  await pause(500);
  // …where the cover opens on page 1 while the book slides to its spine.
  const slide = tween(1500, (k) => {
    book.position.x = -W / 2 + (W / 2) * k;
  });
  const light = tween(1900, setMood);
  const rise = moveCamera(topView(), 1900);
  await turn(1, 1000);
  await Promise.all([slide, light, rise]);
  skipping = false;
  opened = true;
  follow = true;
  shelfLight.shadow.autoUpdate = false; // nothing moves over there any more
  lastAspect = camera.aspect;
  root.classList.add('is-open');
});
