// 붓 효과의 계산 부분(화면·DOM을 쓰지 않음). Web Worker(ink-worker.js)와 메인 스레드 대체 경로(ink-qgis.js)가 함께 쓴다.
// 기법: paint-ink-on-scroll(MengTo/Skills, MIT) — 화소마다 도착 시각(붓 경로 + 붓결 + 고정 시드 잡음, 255단계 시계의 2~192),
// 진한 선이 먼저(24·exp(−.024a) 지연). 붓 경로는 이 그림 전용으로 새로 짰다.
import { GEOM } from './qgis-boundary-geom.js';

export const INK_MS = 2300;          // 선화 시계(255단계)의 길이
export const PHOTO_FROM = 1650;      // 사진이 스며 오르기 시작하는 때
export const TOTAL = 3300;           // 전체 길이: 마지막 칸이 다 차오르는 때
export const PHOTO_RAMP = 520;       // 한 자리에서 사진이 0 → 1로 차오르는 시간
export const MW = 48;                // 사진 스밈 가림막 가로 칸 수
const FW = 132;                      // 붓 경로 시간장 가로 칸 수(사진 너비 기준)
export const W = GEOM.w, H = GEOM.h;
export const AR = H / W;             // 세로 좌표를 같은 축척으로(가로 1 = 사진 너비)
export const MH = Math.round(MW * AR);
const FH = Math.round(FW * AR);

// ───── 붓 경로: 경계 다각형을 위쪽(① 근처)에서 시작해 양쪽 변을 함께 따라 내려가 꼬리 끝(③ 아래)에서 만난다 ─────
const P = GEOM.poly.map(([x, y]) => [x, y * AR]);
const N = P.length;
const sAt = new Float32Array(N);     // 꼭짓점마다 0(시작) ~ 1(끝)
(function arcParams() {
  const walk = dir => {
    const idx = [GEOM.start]; let i = GEOM.start;
    while (i !== GEOM.end) { i = (i + dir + N) % N; idx.push(i); }
    const len = [0];
    for (let k = 1; k < idx.length; k++) len.push(len[k - 1] + Math.hypot(P[idx[k]][0] - P[idx[k - 1]][0], P[idx[k]][1] - P[idx[k - 1]][1]));
    const L = len[len.length - 1];
    idx.forEach((v, k) => { sAt[v] = len[k] / L; });
  };
  walk(1); walk(-1);
})();
// 점에서 가장 가까운 경계 위 점: 거리 d(사진 너비 단위)와 그 점의 붓 진행도 s
function nearest(x, y) {
  let best = 1e9, bs = 0;
  for (let j = 0; j < N; j++) {
    const a = P[j], b = P[(j + 1) % N];
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const l2 = vx * vx + vy * vy || 1e-9;
    let t = ((x - a[0]) * vx + (y - a[1]) * vy) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = a[0] + t * vx - x, dy = a[1] + t * vy - y, d2 = dx * dx + dy * dy;
    if (d2 < best) { best = d2; bs = sAt[j] + t * (sAt[(j + 1) % N] - sAt[j]); }
  }
  return [Math.sqrt(best), bs];
}
function insidePoly(x, y) {
  let c = false;
  for (let i = 0, j = N - 1; i < N; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// 번호 원이 붓에 닿는 때: 가장 가까운 경계 점을 붓이 지난 뒤. ④는 다각형 밖이라 ③ 다음
const LABELS = Object.entries(GEOM.labels).map(([n, [x, y, r]]) => {
  const [, s] = nearest(x, y * AR);
  return { x, y: y * AR, r: r * 1.15, at: n === '4' ? 0.60 : 0.08 + 0.50 * s };
});

let seed = 11;
const rand = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
// 붓결에 쓰는 사인은 표에서 읽는다(화소마다 삼각함수 네 번 → 표 조회 네 번)
const SIN = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i / 4096 * 2 * Math.PI));
const K = 4096 / (2 * Math.PI);
const fsin = a => SIN[(a * K | 0) & 4095];
function grain(x, y, v) {
  const g = fsin(441 * v + 3 * fsin(38 * x)) + 0.57 * fsin(1127 * v);
  return 0.012 * g + 0.014 * fsin(39 * x + fsin(y * 33 + Math.PI / 2) * 3) + 0.022 * (rand() - 0.5);
}
// 종류: 0 먹(구조선·밭고랑·나무 갓·흰 선·축척) 1 경계선 2 다각형 속 물감 3 청록 선 4 번호 원(흰 바탕·테두리·숫자)
function path(kind, x, y, d, s) {
  switch (kind) {
    case 1: return 0.03 + 0.50 * s;                  // 경계: 맨 먼저, 두 변이 함께 꼬리까지
    case 4: { let at = 0.9; for (const L of LABELS) if (Math.hypot(x - L.x, y - L.y) < L.r) at = L.at; return at; }
    case 2: return 0.20 + 0.45 * s + 1.4 * d;        // 물감: 경계를 지난 뒤 안쪽으로 스민다
    case 3: return 0.46 + 0.70 * d;                  // 청록 선: 먹보다 한 박자 먼저
    default: return 0.50 + 1.10 * d;                 // 먹: 경계에서 바깥으로 번진다(밭고랑은 옆으로 한 줄씩)
  }
}

const noSlice = async () => {};

// 선화 RGBA(사진 크기 W×H)에서 칠할 화소 목록과 도착 단계를 만든다. slice는 메인 스레드에서 쪼개 돌릴 때만
export async function prepareInk(px, slice = noSlice) {
  seed = 11;
  // 시간장: 칸마다 경계까지의 거리와 붓 진행도. 화소에서는 쌍선형으로 이어 읽는다(칸 모양 앞머리가 보이지 않게)
  const fd = new Float32Array(FW * FH), fs = new Float32Array(FW * FH);
  for (let j = 0; j < FH; j++) {
    await slice();
    const y = (j + 0.5) / FH * AR;
    for (let i = 0; i < FW; i++) { const r = nearest((i + 0.5) / FW, y); fd[j * FW + i] = r[0]; fs[j * FW + i] = r[1]; }
  }
  const lerp = (arr, gx, gy) => {
    const x0 = Math.max(0, Math.min(FW - 2, Math.floor(gx))), y0 = Math.max(0, Math.min(FH - 2, Math.floor(gy)));
    const tx = Math.max(0, Math.min(1, gx - x0)), ty = Math.max(0, Math.min(1, gy - y0)), k = y0 * FW + x0;
    return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - ty) + (arr[k + FW] * (1 - tx) + arr[k + FW + 1] * tx) * ty;
  };
  const delay = Uint8Array.from({ length: 256 }, (_, a) => Math.round(24 * Math.exp(-a * 0.024)));
  const boxes = LABELS.map(L => [L.x - L.r, L.x + L.r, L.y - L.r, L.y + L.r]);
  let count = 0;
  for (let o = 3; o < px.length; o += 4) if (px[o]) count++;
  const marks = new Uint32Array(count), arrival = new Uint8Array(count), cover = new Uint8Array(count), kinds = new Uint8Array(count);
  let c = 0;
  for (let y = 0; y < H; y++) {
    await slice();
    const gy = (y + 0.5) * FH / H - 0.5, ny = (y + 0.5) / H * AR;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4, a = px[o + 3];
      if (!a) continue;
      const r = px[o], g = px[o + 1], b = px[o + 2];
      const nx = (x + 0.5) / W, gx = (x + 0.5) * FW / W - 0.5;
      const d = lerp(fd, gx, gy), s = lerp(fs, gx, gy);
      let kind = 0;
      if (r > g + 40 && g > b + 30) kind = a >= 60 ? 1 : 2;
      else if (g > r + 60 && b > r + 60) kind = 3;
      else if (Math.max(r, g, b) - Math.min(r, g, b) < 70) {
        for (let q = 0; q < boxes.length; q++) {
          const B = boxes[q];
          if (nx > B[0] && nx < B[1] && ny > B[2] && ny < B[3] && Math.hypot(nx - LABELS[q].x, ny - LABELS[q].y) < LABELS[q].r) { kind = 4; break; }
        }
      }
      const t = path(kind, nx, ny, d, s) + grain(nx, ny, kind === 1 ? s : d * 3);
      marks[c] = o + 3; cover[c] = a; kinds[c] = kind;
      arrival[c] = Math.min(250, Math.round(200 * Math.min(0.96, Math.max(0.012, t))) + delay[a]);
      c++;
    }
  }
  // 사진 스밈 가림막(MW×MH 칸)의 도착 시각(ms): 다각형 안에서 먼저, 바깥은 경계에서 멀수록 늦게
  const maskAt = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    const x = (i + 0.5) / MW, y = (j + 0.5) / MH * AR, [d, s] = nearest(x, y);
    const blot = 0.07 * Math.sin(9 * x + 5 * Math.sin(7 * y)) + 0.05 * Math.sin(17 * y - 4 * x) + 0.06 * (rand() - 0.5);
    const u = insidePoly(x, y) ? 0.08 + 0.22 * s : 0.25 + 0.75 * Math.min(1, d / 0.42);
    maskAt[j * MW + i] = PHOTO_FROM + (TOTAL - PHOTO_RAMP - PHOTO_FROM) * Math.min(1, Math.max(0, u + blot));
  }
  return { count, marks, arrival, cover, kinds, maskAt };
}
