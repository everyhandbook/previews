/*
  첫 화면 3D 장면(시안): 비스듬히 내려다본 들판 — 논 필지 격자, 숲 덩어리, 개울, 먼 쪽 안개 — 위에
  빨강 경계선이 필지를 따라 다시 그어진다. 사진(QGIS에서 AI가 논·숲 경계를 다시 그은 화면)의 일을 3D로 옮긴 것.

  기법 출처: MengTo/Skills 「light-threejs-backgrounds」(MIT, f66477f)의 원칙과 흐름만 가져왔다.
  - 글자는 HTML 그대로, 이 canvas는 장식(aria-hidden, pointer-events: none). 시차 입력은 부모 섹션에서 듣는다.
  - 오른쪽 위 따뜻한 역광(방향 .43, .65, -.72) + 차가운 보조광(반구광).
  - 불투명 색과 깊이를 한 번에 그린 뒤, 합성 단계에서 깊이·해 방향으로 공기(안개)를 얹는다.
  - 그림자는 한 번만 굽고, 테마가 바뀔 때만 다시 굽는다. 하늘 반사(PMREM)는 첫 컴파일이 길어 쓰지 않는다.
  - 재질 설정을 맞춰 셰이더 프로그램 수를 줄였다(Windows ANGLE의 첫 컴파일이 메인 스레드를 막는 시간 단축).
  - 포인터 시차는 초당 3으로 감쇠, 카메라만 움직인다(글자는 절대 같이 움직이지 않음).
  - 그리기 버퍼는 DPR 1.5와 면적 280만 화소로 묶고, 약 30fps. 움직일 것이 없으면 루프를 멈춘다.
  - reduced-motion이면 멈춘 한 장, 섹션·탭이 안 보이면 정지.
*/
import * as T from '../three/three.module.min.js';

/* ───── 작은 도구: 고정 씨앗 난수와 값 잡음(매번 같은 들판) ───── */
let seed = 20261207;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, z) => .55 * vnoise(x, z) + .3 * vnoise(x * 2.1 + 5.2, z * 2.1 - 1.3) + .15 * vnoise(x * 4.3 - 3.1, z * 4.3 + 7.7);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const col = hex => new T.Color(hex);   // 16진 sRGB → 선형 작업 공간

/* ───── 지형: 평평한 골짜기(논) + 오른쪽·먼 쪽 산자락(숲) ───── */
function hillness(x, z) {
  const right = smooth(22, 44, x + .3 * z);
  const far = smooth(-62, -92, z + .12 * x);
  const left = smooth(-40, -62, x - .2 * z);
  return Math.max(right, far, left * .85);
}
function height(x, z) {
  const h = hillness(x, z);
  if (h <= 0) return 0;
  const ridge = smooth(-90, -230, z) * (5 + 15 * fbm(x * .012 + 3, z * .02));   // 먼 능선: 안개 속에 겹겹이
  return h * h * (2.4 + 10 * fbm(x * .04, z * .04)) + ridge;
}
// 골짜기로 뻗어 들어온 숲 혀(사진 속 숲과 논의 경계 자리)
const TONGUE_A = new T.Vector2(30, -17), TONGUE_B = new T.Vector2(11.5, -5.5);
function tongue(x, z) {
  const p = new T.Vector2(x, z), ab = TONGUE_B.clone().sub(TONGUE_A);
  const t = Math.min(1, Math.max(0, p.clone().sub(TONGUE_A).dot(ab) / ab.lengthSq()));
  const d = p.distanceTo(TONGUE_A.clone().addScaledVector(ab, t));
  const r = 3.4 + 2.2 * (1 - t) + 1.6 * vnoise(x * .3, z * .3);
  return 1 - smooth(r * .75, r, d);
}
// 개울: 먼 왼쪽에서 골짜기를 따라 내려와 앞쪽 오른쪽으로 빠진다
const STREAM = new T.CatmullRomCurve3([
  [-30, 0, -78], [-25, 0, -60], [-19, 0, -50], [-17, 0, -40], [-12, 0, -33], [-14, 0, -24], [-10, 0, -15], [-5, 0, -8], [-7, 0, 0],
  [-3, 0, 7], [0, 0, 11], [3, 0, 18], [8, 0, 23], [9, 0, 31], [13, 0, 38], [12, 0, 46],
].map(p => new T.Vector3(...p)), false, 'centripetal');
const STREAM_PTS = STREAM.getSpacedPoints(220);
function streamDist(x, z) {
  if (z < -90 || z > 50 || x < -50 || x > 30) return 99;
  let best = Infinity;
  for (const p of STREAM_PTS) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) best = d; }
  return Math.sqrt(best);
}

/* ───── 논 필지 격자 ───── */
const GRID = { angle: -.16, cw: 3.6, ch: 2.4, bund: .16 };
const U = new T.Vector2(Math.cos(GRID.angle), Math.sin(GRID.angle));
const V = new T.Vector2(-Math.sin(GRID.angle), Math.cos(GRID.angle));
const cellPoint = (i, j) => new T.Vector2().addScaledVector(U, i * GRID.cw).addScaledVector(V, j * GRID.ch);
// 다시 그은 경계: 필지 두렁(격자선)을 따라가는 계단 모양 다각형(격자 단위)
const PLOT_ORIGIN = [-2, -6];
const PLOT = [[0, 0], [4, 0], [4, 1], [6, 1], [6, 4], [5, 4], [5, 6], [2, 6], [2, 5], [0, 5]];
function inPlot(i, j) {   // 칸 (i,j)의 중심이 다각형 안인가
  const x = i + .5 - PLOT_ORIGIN[0], y = j + .5 - PLOT_ORIGIN[1];
  let inside = false;
  for (let a = 0, b = PLOT.length - 1; a < PLOT.length; b = a++) {
    const [xa, ya] = PLOT[a], [xb, yb] = PLOT[b];
    if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside;
  }
  return inside;
}

/* ───── 밝은 판(아침 안개)과 어두운 판(해 질 녘) ───── */
const MOODS = {
  light: {
    sun: new T.Vector3(.43, .65, -.72).normalize(), sunColor: '#ffd6a0', sunI: 3.1,
    hemiSky: '#d6e3ee', hemiGround: '#7a755e', hemiI: 1.05,
    skyTop: '#c3d1dc', skyHorizon: '#f4efe6', glow: '#ffd29a', glowI: .6, disc: 1.2,
    haze: '#e8ebe9', hazeSun: '#fbe6cb', sunPow: 4, density: .0062, start: 40, lift: .08,
    exposure: 1.0, line: '#d92b21', old: '#f6f3ec', windows: false,
  },
  dark: {
    sun: new T.Vector3(.62, .12, -.78).normalize(), sunColor: '#ff9a62', sunI: 2.3,
    hemiSky: '#56698f', hemiGround: '#14130f', hemiI: 1.1,
    skyTop: '#0b0e14', skyHorizon: '#27304a', glow: '#ff8a4c', glowI: .9, disc: 2.2,
    haze: '#192132', hazeSun: '#9a5638', sunPow: 14, density: .0068, start: 36, lift: .1,
    exposure: 1.0, line: '#ff6a55', old: '#8c919c', windows: true,
  },
};

/* ───── 하늘: 지평선 → 위 기울기, 해 쪽 따뜻한 번짐 ───── */
function skyMaterial() {
  return new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { top: { value: new T.Color() }, horizon: { value: new T.Color() }, glow: { value: new T.Color() }, glowI: { value: 1 }, disc: { value: 1 }, sun: { value: new T.Vector3() } },
    vertexShader: 'varying vec3 vDir;void main(){vDir=normalize((modelMatrix*vec4(position,1.)).xyz-cameraPosition);gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
    fragmentShader: `uniform vec3 top,horizon,glow,sun;uniform float glowI,disc;varying vec3 vDir;
      void main(){vec3 d=normalize(vDir);float h=max(d.y,0.);
        vec3 c=mix(horizon,top,pow(smoothstep(-.02,.6,h),.7));
        float s=max(dot(d,sun),0.);
        c+=glow*(glowI*(.55*pow(s,5.)+.45*pow(s,24.))+disc*pow(s,600.));
        gl_FragColor=vec4(c,1.);}`,
  });
}

/* ───── 띠 모양 선(경계선·개울): 꺾이는 곳은 맞춤 이음, 거리 속성 along ───── */
function ribbon(points, width, closed = false, offset = 0, split = false) {
  const pts = closed ? [...points, points[0]] : points;
  const pos = [], off = [], along = [], idx = [];
  let acc = offset;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const prev = k > 0 ? pts[k - 1] : (closed ? pts[pts.length - 2] : null);
    const next = k < pts.length - 1 ? pts[k + 1] : (closed ? pts[1] : null);
    const d1 = prev ? new T.Vector2(p.x - prev.x, p.z - prev.z).normalize() : null;
    const d2 = next ? new T.Vector2(next.x - p.x, next.z - p.z).normalize() : null;
    const t = d1 && d2 ? d1.clone().add(d2).normalize() : (d1 || d2);
    const n = new T.Vector2(-t.y, t.x);
    let miter = 1;
    if (d1 && d2) miter = 1 / Math.max(.4, n.dot(new T.Vector2(-d1.y, d1.x)));
    const hw = width * .5 * miter;
    if (k > 0) acc += p.distanceTo(pts[k - 1]);
    if (split) { pos.push(p.x, p.y, p.z, p.x, p.y, p.z); off.push(n.x * hw, 0, n.y * hw, -n.x * hw, 0, -n.y * hw); }
    else pos.push(p.x + n.x * hw, p.y, p.z + n.y * hw, p.x - n.x * hw, p.y, p.z - n.y * hw);
    along.push(acc, acc);
    if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  // 첫 삼각형의 법선이 아래를 보면 감김을 뒤집는다(앞면만 그리는 재질과 프로그램을 함께 쓰려고)
  if (idx.length >= 3 && !split) {
    const P = i => new T.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const nrm = P(idx[1]).sub(P(idx[0])).cross(P(idx[2]).sub(P(idx[0])));
    if (nrm.y < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('along', new T.Float32BufferAttribute(along, 1));
  if (split) g.setAttribute('offset', new T.Float32BufferAttribute(off, 3));
  g.setIndex(idx);
  return { geometry: g, length: acc - offset };
}
// 선 재질: 그려진 길이(progress)까지만 보인다. 알파 0은 「안개를 덜 얹어라」 표시(합성 단계가 읽는다)
function lineMaterial(alpha = 0) {
  return new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color() }, progress: { value: 1e9 }, widthScale: { value: 1 }, alpha: { value: alpha } },
    // 폭 배율(widthScale): 멀리서 보는 세로 화면에서도 선이 1px로 가늘어지지 않게 구도마다 키운다
    vertexShader: 'attribute float along;attribute vec3 offset;uniform float widthScale;varying float vAlong;void main(){vAlong=along;gl_Position=projectionMatrix*modelViewMatrix*vec4(position+offset*widthScale,1.);}',
    fragmentShader: 'uniform vec3 color;uniform float progress,alpha;varying float vAlong;void main(){if(vAlong>=progress)discard;gl_FragColor=vec4(color,alpha);}',
    side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

function zeroAttrs(g) {
  const n = g.attributes.position.count;
  g.setAttribute('along', new T.Float32BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('offset', new T.Float32BufferAttribute(new Float32Array(n * 3), 3));
  return g;
}

/* ───── 들판 짓기 ───── */
function buildField() {
  const scene = new T.Scene();
  const S = {};   // 테마가 바뀔 때 바꿀 것들

  // 지형: 낮은 다각형 면, 면마다 한 색(골짜기 풀빛 ↔ 산 숲바닥)
  let ground = new T.PlaneGeometry(520, 420, 208, 168).rotateX(-Math.PI / 2).translate(0, 0, -140);
  const gp = ground.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    gp.setY(i, height(x, z) - (streamDist(x, z) < 1.3 ? .12 : 0));
  }
  const gpos = ground.attributes.position, gcol = new Float32Array(gpos.count * 3);
  const valley = col('#d3d0b4'), valley2 = col('#c6c7a4'), hill = col('#5f7649'), hill2 = col('#53663e'), ridge = col('#6a7a6c'), bank = col('#7d8c5e');
  const c = new T.Color();
  for (let v = 0; v < gpos.count; v++) {
    const x = gpos.getX(v), z = gpos.getZ(v);
    const h = hillness(x, z), n = vnoise(x * .25, z * .25);
    c.copy(valley).lerp(valley2, n).lerp(hill.clone().lerp(hill2, n), smooth(.02, .35, h));
    c.lerp(ridge, smooth(-100, -200, z));
    if (streamDist(x, z) < 1.9) c.lerp(bank, .5);
    gcol.set([c.r, c.g, c.b], v * 3);
  }
  ground.setAttribute('color', new T.BufferAttribute(gcol, 3));
  ground = ground.toNonIndexed(); ground.computeVertexNormals();   // 낮은 다각형 면(면마다 법선)
  const groundMesh = new T.Mesh(ground, new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .96 }));
  groundMesh.receiveShadow = true; scene.add(groundMesh);

  // 논 필지: 두렁(바닥 풀빛)만큼 안쪽으로 줄인 얇은 판. 물 댄 논은 하늘을 비춘다
  const box = new T.BoxGeometry(1, 1, 1);
  const crops = [], waters = [], plotCells = [];
  const greens = ['#98ad6a', '#a5b876', '#8aa25f', '#9db06c', '#b3b77e', '#a9b27a'].map(col);
  for (let i = -18; i <= 12; i++) for (let j = -30; j <= 16; j++) {
    const m = cellPoint(i + .5, j + .5);
    if (m.y > 34 || m.y < -46) continue;
    const corners = [cellPoint(i, j), cellPoint(i + 1, j), cellPoint(i, j + 1), cellPoint(i + 1, j + 1)];
    if (corners.some(q => hillness(q.x, q.y) > .002 || tongue(q.x, q.y) > .02 || streamDist(q.x, q.y) < 1.9)) continue;
    if (hash(i * 1.7, j * 2.3) < .05) continue;   // 가끔 빈 필지(밭·창고 터)
    const inside = inPlot(i, j);
    const water = !inside && hash(i * .7 + 3, j * 1.3) < .13;
    const mat = new T.Matrix4().compose(
      new T.Vector3(m.x, .035, m.y),
      new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -GRID.angle),
      new T.Vector3(GRID.cw - 2 * GRID.bund, .07, GRID.ch - 2 * GRID.bund));
    const tint = inside ? col('#a8bd6c') : greens[Math.floor(hash(i + 11, j - 7) * greens.length)].clone().multiplyScalar(.93 + .14 * hash(j, i));
    (water ? waters : crops).push([mat, water ? col('#8fa7ad').multiplyScalar(.9 + .1 * hash(i, j)) : tint]);
    if (inside) plotCells.push(m);
  }
  const instanced = (geo, mat, list, shadow = true) => {
    const mesh = new T.InstancedMesh(geo, mat, list.length);
    list.forEach(([m, cc], k) => { mesh.setMatrixAt(k, m); mesh.setColorAt(k, cc); });
    mesh.receiveShadow = true; mesh.castShadow = shadow; scene.add(mesh); return mesh;
  };
  // 재질 설정(평면 음영·앞면·인스턴스 색)을 맞춰 필지·물 댄 논·나무가 셰이더 프로그램 하나를 함께 쓴다(첫 컴파일 시간 단축)
  instanced(box, new T.MeshStandardMaterial({ flatShading: true, roughness: .9 }), crops, false);
  instanced(box, new T.MeshStandardMaterial({ flatShading: true, roughness: .22 }), waters, false);

  // 개울(물가 풀빛은 지형 색에 섞었다). 개울·집 벽·지붕은 같은 설정이라 프로그램 하나
  const sp = STREAM.getSpacedPoints(160).map(p => new T.Vector3(p.x, .05, p.z));
  const water = ribbon(sp, .85);
  const waterMesh = new T.Mesh(water.geometry, new T.MeshStandardMaterial({ color: col('#3d6878'), roughness: .3, flatShading: true }));
  waterMesh.receiveShadow = true; scene.add(waterMesh);

  // 나무: 낮은 다각형 덩어리(정이십면체)를 산과 숲 혀에. 먼 곳은 성기게
  const trees = [];
  const treeShades = ['#3f5838', '#4b6640', '#577348', '#36502f', '#5f7a47'].map(col);
  for (let x = -110; x < 110; x += 1.25) for (let z = -120; z < 40; z += 1.25) {
    const step = z < -80 ? 2 : 1;
    if ((Math.round(x / 1.25) % step) || (Math.round(z / 1.25) % step)) continue;
    const jx = x + (hash(x, z) - .5) * 1.1, jz = z + (hash(z, x) - .5) * 1.1;
    const h = hillness(jx, jz), tg = tongue(jx, jz);
    const dens = Math.max(smooth(.12, .45, h) * (.35 + .65 * smooth(.3, .62, fbm(jx * .07 + 9, jz * .07))), tg);
    if (hash(jx * 3.1, jz * 1.7) > dens * .95) continue;
    if (streamDist(jx, jz) < 2.4) continue;
    const r = (.75 + .6 * hash(jz, jx)) * (z < -80 ? 1.6 : 1);
    const y = height(jx, jz);
    const m = new T.Matrix4().compose(new T.Vector3(jx, y + r * .9, jz),
      new T.Quaternion().setFromEuler(new T.Euler(hash(jx, 1) * 3, hash(jz, 2) * 3, 0)),
      new T.Vector3(r, r * 1.25, r));
    trees.push([m, treeShades[Math.floor(hash(jx + 2, jz - 2) * treeShades.length)]]);
  }
  instanced(new T.IcosahedronGeometry(1, 0), new T.MeshStandardMaterial({ flatShading: true, roughness: .92 }), trees, true);

  // 집 몇 채: 흰 벽 + 청회색 지붕(빨강은 경계선 하나만 쓰도록 지붕은 빨갛지 않게). 어두운 판에서는 창에 불
  const houses = [[-21, -27, .3], [-17.5, -29.5, -.2], [-25, -21, .1], [23, -30, -.5], [-9, -40, .2], [16, 8, .4]];
  const wallMat = new T.MeshStandardMaterial({ color: col('#ece8de'), roughness: .85, flatShading: true });
  const roofMat = new T.MeshStandardMaterial({ color: col('#5d6770'), roughness: .7, flatShading: true });
  const roofGeo = new T.CylinderGeometry(.82, .82, 2.1, 3, 1).rotateZ(Math.PI / 2).scale(1, .5, 1.05);
  const windowMat = lineMaterial(1); windowMat.uniforms.color.value = col('#ffb86a');   // 선과 같은 프로그램(빛 받지 않는 단색)
  const windows = [];
  for (const [x, z, a] of houses) {
    const y = height(x, z), g = new T.Group();
    const wall = new T.Mesh(box, wallMat); wall.scale.set(2, 1, 1.4); wall.position.y = .5; wall.castShadow = wall.receiveShadow = true; g.add(wall);
    const roof = new T.Mesh(roofGeo, roofMat); roof.position.y = 1.2; roof.castShadow = true; g.add(roof);
    g.position.set(x, y, z); g.rotation.y = a; scene.add(g);
    const w = new T.Mesh(zeroAttrs(new T.PlaneGeometry(.32, .28)), windowMat); w.position.set(.35, .48, .71); g.add(w);
    windows.push(w);   // 창은 집에 붙여 둔 채 켜고 끄기만 한다
  }
  S.windows = windows;

  // 경계선: 옛 경계(흐린 손그림 선)와 다시 그은 경계(빨강, 두렁을 따라 직각으로)
  const plotWorld = PLOT.map(([a, b]) => cellPoint(a + PLOT_ORIGIN[0], b + PLOT_ORIGIN[1]));
  const oldPts = [];
  for (let k = 0; k < 64; k++) {   // 다각형 무게중심을 둘러싼 울퉁불퉁한 고리
    const ctr = plotWorld.reduce((s, p) => s.add(p), new T.Vector2()).divideScalar(plotWorld.length);
    const ang = k / 64 * Math.PI * 2;
    const rx = 7.2 + 1.3 * vnoise(Math.cos(ang) * 2 + 4, Math.sin(ang) * 2), rz = 5.3 + 1.1 * vnoise(Math.sin(ang) * 2, Math.cos(ang) * 2 + 9);
    const d = new T.Vector2(Math.cos(ang) * rx, Math.sin(ang) * rz).rotateAround(new T.Vector2(), GRID.angle);
    oldPts.push(new T.Vector3(ctr.x + d.x + .6, .1, ctr.y + d.y - .4));
  }
  const oldLine = ribbon(oldPts, .1, true, 0, true);
  const oldMat = lineMaterial(1);
  scene.add(new T.Mesh(oldLine.geometry, oldMat));

  const redMat = lineMaterial(0);
  const plotLine = ribbon(plotWorld.map(p => new T.Vector3(p.x, .12, p.y)), .26, true, 0, true);
  scene.add(new T.Mesh(plotLine.geometry, redMat));
  // 숲 혀 가장자리를 따라 두 번째 빨강 선(숲 경계)
  const edge = [];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40, a = TONGUE_A.clone().lerp(TONGUE_B, t);
    const ab = TONGUE_B.clone().sub(TONGUE_A).normalize(), n = new T.Vector2(ab.y, -ab.x);
    let r = 0; for (let s = 0; s < 14 && tongue(a.x + n.x * r, a.y + n.y * r) > .3; s++) r += .5;
    edge.push(new T.Vector3(a.x + n.x * (r + .8), .12, a.y + n.y * (r + .8)));
  }
  // 혀 끝을 돌아 반대쪽으로
  for (let k = 0; k <= 12; k++) {
    const ang = Math.PI / 2 - k / 12 * Math.PI, ab = TONGUE_B.clone().sub(TONGUE_A).normalize();
    const n = new T.Vector2(ab.y, -ab.x), dir = n.clone().multiplyScalar(Math.sin(ang)).addScaledVector(ab, Math.cos(ang));
    let r = 0; for (let s = 0; s < 14 && tongue(TONGUE_B.x + dir.x * r, TONGUE_B.y + dir.y * r) > .3; s++) r += .5;
    edge.push(new T.Vector3(TONGUE_B.x + dir.x * (r + .8), .12, TONGUE_B.y + dir.y * (r + .8)));
  }
  const edgeLine = ribbon(edge.filter(p => hillness(p.x, p.z) < .01), .22, false, plotLine.length + 3, true);
  scene.add(new T.Mesh(edgeLine.geometry, redMat));
  // 꼭짓점 손잡이(QGIS 편집 점처럼 작은 네모): 선이 지나가면 하나씩 나타난다
  const handleAt = [];
  let acc = 0;
  plotWorld.forEach((p, k) => { if (k) acc += p.distanceTo(plotWorld[k - 1]); handleAt.push(acc); });
  const hp = [], ho = [], ha = [], hi = [];
  const cube = new T.BoxGeometry(.7, .06, .7).rotateY(-GRID.angle);
  plotWorld.forEach((p, k) => {
    const base = hp.length / 3, cp = cube.attributes.position;
    for (let v = 0; v < cp.count; v++) { hp.push(p.x, .14, p.y); ho.push(cp.getX(v), cp.getY(v), cp.getZ(v)); ha.push(handleAt[k]); }
    cube.index.array.forEach(i => hi.push(base + i));
  });
  const hg = new T.BufferGeometry();
  hg.setAttribute('position', new T.Float32BufferAttribute(hp, 3)); hg.setAttribute('offset', new T.Float32BufferAttribute(ho, 3));
  hg.setAttribute('along', new T.Float32BufferAttribute(ha, 1)); hg.setIndex(hi);
  scene.add(new T.Mesh(hg, redMat));
  S.lines = { red: redMat, old: oldMat, total: plotLine.length + 3 + edgeLine.length };

  // 하늘
  const skyMat = skyMaterial();
  const sky = new T.Mesh(new T.SphereGeometry(800, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  S.sky = skyMat;

  // 빛: 오른쪽 위 뒤에서 오는 따뜻한 해(그림자 한 번만 굽기) + 차가운 반구광
  const sun = new T.DirectionalLight('#ffffff', 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
  sun.target.position.set(0, 0, -24); scene.add(sun, sun.target);
  const hemi = new T.HemisphereLight('#ffffff', '#000000', 1); scene.add(hemi);
  S.sun = sun; S.hemi = hemi;

  const focus = plotWorld.reduce((s, p) => s.add(p), new T.Vector2()).divideScalar(plotWorld.length);
  return { scene, S, focus: new T.Vector3(focus.x + 1.5, 0, focus.y - .5) };
}

/* ───── 합성: 깊이로 거리를 구해 공기(안개)를 얹고, 해 쪽은 따뜻하게 ───── */
const FULL = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const COMPOSITE = `
uniform sampler2D tColor,tDepth;uniform mat4 projInv,camWorld;uniform vec3 eye,sun,haze,hazeSun;
uniform float density,start,lift,exposure,sunPow;varying vec2 vUv;
void main(){
  vec4 src=texture2D(tColor,vUv);vec3 c=src.rgb;
  float d=texture2D(tDepth,vUv).x;
  vec4 v=projInv*vec4(vUv*2.-1.,d*2.-1.,1.);v.xyz/=v.w;
  vec3 wp=(camWorld*vec4(v.xyz,1.)).xyz;vec3 dir=normalize(wp-eye);
  float toSun=max(dot(dir,sun),0.);
  vec3 air=mix(haze,hazeSun,pow(toSun,sunPow)*.9);
  if(d<.99999){
    float dist=length(v.xyz);
    float f=1.-exp(-density*max(dist-start,0.));
    f*=.7+.3*exp(-max(wp.y,0.)*lift);          // 낮은 공기가 더 짙다
    f*=src.a;                      // 경계선(알파 0)은 안개를 덜 받는다
    c=mix(c,air,clamp(f,0.,.97));
  }
  c*=exposure;
  vec3 e=max(c-.8,0.);c=min(c,.8)+e/(1.+e*5.);   // 밝은 곳만 부드럽게 눌러 종이색을 넘지 않게
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;   // 띠 무늬 방지
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

/* ───── 카메라 구도: 넓은 화면은 초점을 오른쪽 62%에, 쌓이는 화면(1023px 이하)은 아래 66%에 ───── */
function frame(camera, focus, w, h, px, py) {
  const stacked = innerWidth < 1024;
  const portrait = h > w;
  // 세로 화면은 가로 시야가 좁아 다각형과 숲 혀가 함께 들어오도록 더 멀리서, 초점은 숲 쪽으로 조금
  const dist = stacked ? (portrait ? 178 : 96) : 76;
  const pitch = stacked ? (portrait ? .42 : .3) : .19, yaw = stacked ? -.1 : -.18;
  const dir = new T.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  camera.fov = stacked ? (portrait ? 30 : 30) : 30;
  camera.aspect = w / h;
  const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), dir).normalize();
  const aim = focus.clone().addScaledVector(right, stacked ? 3 : 0);
  // 시차: 카메라는 옆으로 2.2, 위아래 .8까지, 보는 점은 .5 / .18만(데모의 .76·.27 / .18·.06 비율을 거리에 맞춰 키움)
  camera.position.copy(aim).addScaledVector(dir, dist).addScaledVector(right, px * 2.2).add(new T.Vector3(0, -py * .8, 0));
  camera.lookAt(aim.clone().addScaledVector(right, px * .5).add(new T.Vector3(0, -py * .18, 0)));
  camera.updateProjectionMatrix();
  // 렌즈 이동(원근은 그대로, 초점만 화면의 다른 자리로): 넓은 화면은 오른쪽 63%·조금 아래, 쌓이는 화면은 아래 68%
  const sx = stacked ? 0 : .26, sy = stacked ? -.36 : -.16;
  camera.projectionMatrix.elements[8] = -sx;
  camera.projectionMatrix.elements[9] = -sy;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return dist;
}

function resizeScene(renderer, width, height) {
  const scale = Math.min(1.5, devicePixelRatio, Math.sqrt(2800000 / (width * height)), renderer.capabilities.maxTextureSize / Math.max(width, height));
  renderer.setDrawingBufferSize(width, height, scale);
}

export function mountField(canvas) {
  const born = performance.now();
  let renderer;
  try { renderer = new T.WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'low-power' }); }
  catch { return null; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const { scene, S, focus } = buildField();
  const camera = new T.PerspectiveCamera(30, 1, .5, 900);

  const type = renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType;
  const rt = new T.WebGLRenderTarget(1, 1, { type, samples: 4 });
  rt.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
  const u = {
    tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture },
    projInv: { value: camera.projectionMatrixInverse }, camWorld: { value: camera.matrixWorld }, eye: { value: camera.position },
    sun: { value: new T.Vector3() }, haze: { value: new T.Color() }, hazeSun: { value: new T.Color() },
    density: { value: .01 }, start: { value: 10 }, lift: { value: .1 }, exposure: { value: 1 }, sunPow: { value: 4 },
  };
  const post = new T.Scene(), screen = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ vertexShader: FULL, fragmentShader: COMPOSITE, uniforms: u, depthTest: false, depthWrite: false }));
  quad.frustumCulled = false; post.add(quad);

  let dark = null, startBase = 40;
  function setMood(isDark) {
    dark = isDark;
    const m = isDark ? MOODS.dark : MOODS.light;
    S.sky.uniforms.top.value.set(m.skyTop); S.sky.uniforms.horizon.value.set(m.skyHorizon);
    S.sky.uniforms.glow.value.set(m.glow); S.sky.uniforms.glowI.value = m.glowI; S.sky.uniforms.disc.value = m.disc;
    S.sky.uniforms.sun.value.copy(m.sun);
    S.sun.color.set(m.sunColor); S.sun.intensity = m.sunI;
    S.sun.position.copy(S.sun.target.position).addScaledVector(m.sun, 150);
    S.hemi.color.set(m.hemiSky); S.hemi.groundColor.set(m.hemiGround); S.hemi.intensity = m.hemiI;
    u.sun.value.copy(m.sun); u.haze.value.set(m.haze); u.hazeSun.value.set(m.hazeSun);
    u.density.value = m.density; u.sunPow.value = m.sunPow; startBase = m.start; u.start.value = m.start; u.lift.value = m.lift; u.exposure.value = m.exposure;
    S.lines.red.uniforms.color.value.set(m.line);
    S.lines.old.uniforms.color.value.set(m.old);
    S.windows.forEach(w => { w.visible = m.windows; });
    renderer.shadowMap.needsUpdate = true;
  }
  const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  setMood(isDark());

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true, pending = false, last = -Infinity, oldW = 0, oldH = 0, oldStack = null;
  let tx = 0, ty = 0, x = 0, y = 0, t0 = null, frames = 0, dirty = true, ready = false;
  const total = S.lines.total;
  function wake() { if (!pending && visible && !document.hidden) { pending = true; requestAnimationFrame(draw); } }
  function draw(now) {
    pending = false;
    if (!ready || !visible || document.hidden) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const still = motion.matches;
    if (!still && !dirty && now - last < 32) { wake(); return; }   // 약 30fps
    const dt = Number.isFinite(last) ? Math.min(.1, (now - last) / 1000) : 0; last = now;
    const stack = innerWidth < 1024;
    if (w !== oldW || h !== oldH || stack !== oldStack) {
      resizeScene(renderer, w, h); rt.setSize(canvas.width, canvas.height);
      oldW = w; oldH = h; oldStack = stack;
    }
    let progress = total;
    if (still) { x = 0; y = 0; }
    else {
      x = T.MathUtils.damp(x, tx, 3, dt); y = T.MathUtils.damp(y, ty, 3, dt);
      if (t0 === null) t0 = now;
      const k = Math.min(1, Math.max(0, (now - t0 - 500) / 3200));
      progress = total * (1 - Math.pow(1 - k, 3));
    }
    if (canvas.dataset.still === 'bare') progress = 0;   // 정지 그림(field-*.webp)을 다시 뽑을 때만: 빨강 선 없이
    S.lines.red.uniforms.progress.value = progress;
    const ws = stack ? (h > w ? 1.6 : 1.2) : 1;
    S.lines.red.uniforms.widthScale.value = S.lines.old.uniforms.widthScale.value = ws;
    const t = performance.now();
    // 안개는 넓은 화면 거리(76) 기준으로 맞췄다. 더 멀리서 보는 세로 화면은 그만큼 늦게 시작해 같은 맑기로
    u.start.value = startBase + frame(camera, focus, w, h, x, y) - 76;
    renderer.setRenderTarget(rt); renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.render(post, screen);
    frames++; canvas.dataset.frames = String(frames);
    canvas.dataset.ms = (performance.now() - t).toFixed(1);   // 확인용: 마지막 프레임의 CPU 제출 시간
    if (canvas.dataset.rendered !== 'true') { canvas.dataset.rendered = 'true'; canvas.dataset.firstMs = String(Math.round(performance.now() - born)); }
    dirty = false;
    const moving = !still && (Math.abs(x - tx) > 2e-3 || Math.abs(y - ty) > 2e-3 || progress < total);
    if (moving) wake();
  }
  const host = canvas.parentElement;
  host.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || motion.matches) return;   // 움직임 줄이기: 멈춘 한 장 그대로
    const b = canvas.getBoundingClientRect();
    tx = T.MathUtils.clamp((e.clientX - b.left) / b.width * 2 - 1, -1, 1);
    ty = T.MathUtils.clamp((e.clientY - b.top) / b.height * 2 - 1, -1, 1);
    wake();
  });
  host.addEventListener('pointerleave', () => { if (motion.matches) return; tx = ty = 0; wake(); });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; last = -Infinity; if (visible) { dirty = true; wake(); } }).observe(canvas);
  new ResizeObserver(() => { dirty = true; wake(); }).observe(canvas);
  motion.addEventListener('change', () => { dirty = true; wake(); });
  document.addEventListener('visibilitychange', () => { last = -Infinity; wake(); });
  // 테마 버튼: 새로고침 없이 조명·안개·선 색을 바꾸고 그림자를 다시 굽는다
  new MutationObserver(() => { if (isDark() !== dark) { setMood(isDark()); dirty = true; wake(); } })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); canvas.dataset.rendered = 'false'; visible = false; });
  canvas.addEventListener('webglcontextrestored', () => { visible = true; setMood(isDark()); dirty = true; wake(); });
  // 셰이더를 먼저 비동기로 컴파일한다(Windows의 ANGLE은 첫 컴파일이 길어 메인 스레드를 막는다). 그동안은 정지 그림이 보인다
  frame(camera, focus, canvas.clientWidth || 1, canvas.clientHeight || 1, 0, 0);
  // 4초 안에 끝나지 않으면 기다리지 않고 그린다(병렬 컴파일 확장이 없거나 느린 환경의 상한)
  Promise.race([Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(post, screen)]), new Promise(r => setTimeout(r, 4000))])
    .catch(() => {}).then(() => { ready = true; canvas.dataset.compileMs = String(Math.round(performance.now() - born)); dirty = true; wake(); });
  return { renderer };
}
