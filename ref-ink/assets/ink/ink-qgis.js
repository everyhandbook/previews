// 첫 화면 QGIS 사진의 「붓 효과」(paint-ink-on-scroll 기법, MengTo/Skills MIT를 이 그림에 맞춰 새로 짬).
//   ① 사진에서 뽑은 선화(assets/ink/qgis-boundary-ink.png)가 붓으로 그려진다 — 경계 다각형이 먼저, 번호 1→2→3→4 순서로
//   ② 경계에서 바깥으로 숲 가장자리·길·밭고랑이 번진다
//   ③ 다 마를 즈음 실제 항공사진이 다각형 안에서부터 스며 올라와 선화를 덮는다
//   ④ 끝나면 원래 <img>로 넘기고 캔버스를 지운다 — 최종 화면은 연출이 없을 때와 같은 사진
// 원래 사진은 head의 한 줄(html.ink-wait)이 첫 그림 전에 가려 둔다. 움직임 줄이기·스크립트 없음·캔버스 실패·
// 디코드 실패·자동 화면 캡처(HeadlessChrome, data-motion="live"가 아니면)에서는 사진을 곧바로 보인다.
import { GEOM } from './qgis-boundary-geom.js';

const html = document.documentElement;
const INK_MS = 2300;          // 선화 시계(255단계)의 길이
const PHOTO_FROM = 1650;      // 사진이 스며 오르기 시작하는 때
const TOTAL = 3300;           // 전체 길이: 마지막 칸이 다 차오르는 때
const PHOTO_RAMP = 520;       // 한 자리에서 사진이 0 → 1로 차오르는 시간
const FW = 132;               // 붓 경로 시간장 가로 칸 수(사진 너비 기준)
const MW = 48;                // 사진 스밈 가림막 가로 칸 수

function reveal() { html.classList.remove('ink-wait'); html.classList.add('ink-done'); }

// ───── 붓 경로: 경계 다각형을 위쪽(① 근처)에서 시작해 양쪽 변을 함께 따라 내려가 꼬리 끝(③ 아래)에서 만난다 ─────
const AR = GEOM.h / GEOM.w;   // 세로 좌표를 같은 축척으로(가로 1 = 사진 너비)
const P = GEOM.poly.map(([x, y]) => [x, y * AR]);
const N = P.length;
const sAt = new Float32Array(N);   // 꼭짓점마다 0(시작) ~ 1(끝)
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
  const at = n === '4' ? 0.60 : 0.03 + 0.50 * s + 0.05;
  return { x, y: y * AR, r: r * 1.15, at };
});

// 시간장(0~1): 종류별 경로 + 붓결(두 방향 물결) + 고정 시드 잡음 — 스킬의 brushTimes와 같은 생각
async function brushField(fw, fh, slice) {
  const d = new Float32Array(fw * fh), s = new Float32Array(fw * fh);
  for (let j = 0; j < fh; j++) {
    await slice();
    const y = (j + 0.5) / fh * AR;
    for (let i = 0; i < fw; i++) {
      const x = (i + 0.5) / fw, k = j * fw + i;
      const r = nearest(x, y); d[k] = r[0]; s[k] = r[1];
    }
  }
  return { d, s };
}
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
// 종류: 0 먹(구조선·밭고랑·나무 갓·흰 선·축척) 1 경계선 2 다각형 속 물감 3 청록 선 4 번호
function path(kind, x, y, d, s) {
  switch (kind) {
    case 1: return 0.03 + 0.50 * s;                                      // 경계: 맨 먼저, 두 변이 함께 꼬리까지
    case 4: { let at = 0.9; for (const L of LABELS) if (Math.hypot(x - L.x, y - L.y) < L.r) at = L.at; return at; }
    case 2: return 0.20 + 0.45 * s + 1.4 * d;                            // 물감: 경계를 지난 뒤 안쪽으로 스민다
    case 3: return 0.46 + 0.70 * d;                                      // 청록 선: 먹보다 한 박자 먼저
    default: return 0.50 + 1.10 * d;                                     // 먹: 경계에서 바깥으로 번진다(밭고랑은 옆으로 한 줄씩)
  }
}

// 색 토큰을 실제 rgb로
function tokenRGB(el, prop) {
  const probe = document.createElement('i');
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${prop})`;
  el.appendChild(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [10, 10, 10];
  probe.remove();
  return m.slice(0, 3).map(Number);
}

// 메인 스레드를 오래 막지 않도록 준비 계산을 40ms 이하 조각으로 나눈다(긴 작업 기준 50ms 미만. 조각 사이에 브라우저가 그림·입력을 처리)
const nextTask = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
function slicer(budget = 40) {
  let t = performance.now();
  return async () => { if (performance.now() - t > budget) { await nextTask(); t = performance.now(); } };
}

async function prepare(img, plate, media, fieldReady) {
  const prof = window.__inkProfile, mark = l => prof && prof.push([l, +performance.now().toFixed(1)]);
  mark('prep0');
  // 화면에 실제로 보이는 크기 이하로 계산한다(스킬 4단계): object-fit: cover 배율 × 기기 화소비
  const box = media.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.max(box.width / GEOM.w, box.height / GEOM.h);
  const iw = Math.max(120, Math.min(GEOM.w, Math.ceil(GEOM.w * scale * dpr)));
  const ih = Math.round(iw * GEOM.h / GEOM.w);
  const fit = getComputedStyle(img);
  const layer = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h; c.className = 'ink-layer'; c.setAttribute('aria-hidden', 'true');
    c.style.objectPosition = fit.objectPosition;   // 사진과 같은 자르기
    return c;
  };
  const photo = layer(GEOM.w, GEOM.h), ink = layer(iw, ih);
  const pctx = photo.getContext('2d'), ctx = ink.getContext('2d', { willReadFrequently: true });
  if (!pctx || !ctx) return null;
  ctx.drawImage(plate, 0, 0, iw, ih);
  const frame = ctx.getImageData(0, 0, iw, ih), px = frame.data;
  ctx.clearRect(0, 0, iw, ih);

  mark('plateRead');
  const slice = slicer();
  await nextTask();
  const fh = Math.round(FW * AR);
  mark('field0');
  const F = await fieldReady;          // 모듈을 읽자마자 디코드와 나란히 계산해 둔 시간장
  mark('field1');
  mark('scan0');

  const dark = html.getAttribute('data-theme') === 'dark';
  const inkRGB = tokenRGB(media, '--ink');
  const teal = dark ? [42, 209, 174] : [16, 138, 118];   // 밝은 바탕에서는 사진 청록이 흐려 한 단계 깊게
  const delay = Uint8Array.from({ length: 256 }, (_, a) => Math.round(24 * Math.exp(-a * 0.024)));
  const total = iw * ih;
  const marks = new Uint32Array(total), arrival = new Uint8Array(total), cover = new Uint8Array(total);
  let count = 0;
  // 시간장은 칸 사이를 쌍선형으로 이어 읽는다(칸 모양 앞머리가 보이지 않게)
  const lerpField = (arr, gx, gy) => {
    const x0 = Math.max(0, Math.min(FW - 2, Math.floor(gx))), y0 = Math.max(0, Math.min(fh - 2, Math.floor(gy)));
    const tx = Math.max(0, Math.min(1, gx - x0)), ty = Math.max(0, Math.min(1, gy - y0)), k = y0 * FW + x0;
    return (arr[k] * (1 - tx) + arr[k + 1] * tx) * (1 - ty) + (arr[k + FW] * (1 - tx) + arr[k + FW + 1] * tx) * ty;
  };
  // 번호 원은 사각 범위 안에서만 확인한다
  const boxes = LABELS.map(L => [L.x - L.r, L.x + L.r, L.y - L.r, L.y + L.r]);
  for (let y = 0; y < ih; y++) {
    await slice();
    const gy = (y + 0.5) * fh / ih - 0.5, ny = (y + 0.5) / ih * AR;
    for (let x = 0; x < iw; x++) {
      const o = (y * iw + x) * 4, a = px[o + 3];
      if (!a) continue;
      const r = px[o], g = px[o + 1], b = px[o + 2];
      const nx = (x + 0.5) / iw, gx = (x + 0.5) * FW / iw - 0.5;
      const fd = lerpField(F.d, gx, gy), fs = lerpField(F.s, gx, gy);
      let kind = 0, alpha = a;
      if (r > g + 40 && g > b + 30) kind = a >= 60 ? 1 : 2;
      else if (g > r + 60 && b > r + 60) kind = 3;
      else if (Math.max(r, g, b) - Math.min(r, g, b) < 70) {
        for (let q = 0; q < 4; q++) {
          const B = boxes[q];
          if (nx > B[0] && nx < B[1] && ny > B[2] && ny < B[3] && Math.hypot(nx - LABELS[q].x, ny - LABELS[q].y) < LABELS[q].r) { kind = 4; break; }
        }
      }
      if (kind === 2 && dark) alpha = Math.round(a * 0.6);                    // 어두운 바탕에서 물감이 탁해지지 않게
      if (kind === 0 || kind === 4) { px[o] = inkRGB[0]; px[o + 1] = inkRGB[1]; px[o + 2] = inkRGB[2]; }
      else if (kind === 3) { px[o] = teal[0]; px[o + 1] = teal[1]; px[o + 2] = teal[2]; }
      const v = kind === 1 ? fs : fd * 3;
      const t = path(kind, nx, ny, fd, fs) + grain(nx, ny, v);
      marks[count] = o + 3; cover[count] = alpha;
      arrival[count] = Math.min(250, Math.round(200 * Math.min(0.96, Math.max(0.012, t))) + delay[a]);
      count++;
    }
  }
  // 사진 스밈 가림막: 다각형 안에서 먼저, 바깥은 경계에서 멀수록 늦게. 낮은 해상도를 부드럽게 늘려 번진 가장자리를 만든다
  const mh = Math.round(MW * AR), mask = document.createElement('canvas');
  mask.width = MW; mask.height = mh;
  const mctx = mask.getContext('2d'), mframe = mctx.createImageData(MW, mh), mpx = mframe.data;
  const mAt = new Float32Array(MW * mh);
  for (let j = 0; j < mh; j++) for (let i = 0; i < MW; i++) {
    const x = (i + 0.5) / MW, y = (j + 0.5) / mh * AR, [d, s] = nearest(x, y);
    const blot = 0.07 * Math.sin(9 * x + 5 * Math.sin(7 * y)) + 0.05 * Math.sin(17 * y - 4 * x) + 0.06 * (rand() - 0.5);
    const u = insidePoly(x, y) ? 0.08 + 0.22 * s : 0.25 + 0.75 * Math.min(1, d / 0.42);
    mAt[j * MW + i] = PHOTO_FROM + (TOTAL - PHOTO_RAMP - PHOTO_FROM) * Math.min(1, Math.max(0, u + blot));
    mpx[(j * MW + i) * 4] = mpx[(j * MW + i) * 4 + 1] = mpx[(j * MW + i) * 4 + 2] = 0;
  }
  const wet = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const t = Math.min(1, i / 9), dry = Math.max(0, 1 - i / 39); wet[i] = t * t * (3 - 2 * t) * (1 + 2.25 * dry * dry); }

  mark('scan1');
  img.after(photo, ink);
  let inkStep = -1, dryInk = null, photoOn = false;
  return {
    draw(ms) {
      const step = Math.min(255, Math.floor(ms / INK_MS * 255));
      const masking = ms >= PHOTO_FROM;
      if (step !== inkStep || masking) {
        if (!dryInk) {
          if (step !== inkStep) {
            for (let k = 0; k < count; k++) { const dt = step - arrival[k]; px[marks[k]] = dt <= 0 ? 0 : Math.min(255, cover[k] * wet[dt]); }
          }
          ctx.putImageData(frame, 0, 0);
          if (step >= 255) { dryInk = document.createElement('canvas'); dryInk.width = iw; dryInk.height = ih; dryInk.getContext('2d').drawImage(ink, 0, 0); }
        } else { ctx.clearRect(0, 0, iw, ih); ctx.drawImage(dryInk, 0, 0); }
        inkStep = step;
      }
      if (!masking) return;
      for (let k = 0; k < mAt.length; k++) {
        const t = (ms - mAt[k]) / PHOTO_RAMP;
        mpx[k * 4 + 3] = t <= 0 ? 0 : t >= 1 ? 255 : Math.round(255 * t * t * (3 - 2 * t));
      }
      mctx.putImageData(mframe, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';           // 사진이 온 자리의 먹은 걷힌다
      ctx.drawImage(mask, 0, 0, iw, ih);
      ctx.globalCompositeOperation = 'source-over';
      pctx.clearRect(0, 0, GEOM.w, GEOM.h);
      pctx.drawImage(mask, 0, 0, GEOM.w, GEOM.h);
      pctx.globalCompositeOperation = 'source-in';                // 가림막 모양대로 사진
      pctx.drawImage(img, 0, 0, GEOM.w, GEOM.h);
      pctx.globalCompositeOperation = 'source-over';
      photoOn = true;
    },
    finish() { reveal(); photo.remove(); ink.remove(); },
    get photoOn() { return photoOn; }
  };
}

function mount() {
  const img = document.querySelector('.hero__media > img[data-ink]');
  if (!img || !html.classList.contains('ink-wait')) return reveal();   // head가 연출을 고르지 않았거나 안전 시한이 지났다
  const media = img.parentElement;
  window.__inkProfile?.push(['mount', +performance.now().toFixed(1)]);
  let print = null, raf = 0, done = false, entered = false, began = false, startedAt = 0, photoReady = false;
  const io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting) { entered = true; start(); }
    else if (began) finish();                     // 그리는 도중 화면을 벗어나면 마른 결과(원래 사진)로
  });
  const themeWatch = new MutationObserver(() => finish());
  function finish() {
    if (done) return;
    done = true; cancelAnimationFrame(raf);
    io.disconnect(); themeWatch.disconnect();
    if (print) print.finish(); else reveal();
    print = null;
  }
  function start() {
    if (!entered || !print || began || done) return;
    began = true; html.classList.add('ink-run');
    let t0 = startedAt = performance.now(), last = t0;
    const tick = now => {
      // 사진이 스며 오를 차례인데 사진 디코드가 아직이면 그때까지 시계를 멈춘다(선화는 마른 채로 기다림)
      if (!photoReady && now - t0 >= PHOTO_FROM) { t0 += now - last; startedAt = t0; }
      last = now;
      const ms = Math.max(0, now - t0);   // 첫 프레임의 rAF 시각은 시작 시각보다 앞설 수 있다
      if (ms >= TOTAL) return finish();
      const c0 = performance.now();
      print.draw(ms);
      if (window.__inkProfile) window.__inkProfile.push([Math.round(ms), +(performance.now() - c0).toFixed(1)]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  themeWatch.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', finish);
  io.observe(img);
  const fieldReady = brushField(FW, Math.round(FW * AR), slicer());   // 사진과 무관한 계산은 디코드를 기다리지 않는다
  // head 한 줄이 미리 만들어 둔 선화(window.__inkPlate)를 쓴다. 없으면 여기서 받는다
  let plate = window.__inkPlate;
  if (!(plate instanceof HTMLImageElement)) {
    plate = new Image(); plate.decoding = 'async';
    plate.src = new URL('./qgis-boundary-ink.png', import.meta.url).href;
  }
  // 스킬은 「감지 + 디코드」를 기다린다. 처음 1.65초는 선화만 그리므로 선화 디코드로 시작하고,
  // 사진 디코드는 나란히 기다렸다가 스밈 차례에 확인한다(실패하면 원래 사진으로)
  img.decode().then(() => { photoReady = true; }, () => finish());
  plate.decode().then(async () => {
    window.__inkProfile?.push(['decoded', +performance.now().toFixed(1)]);
    if (done || !html.classList.contains('ink-wait')) return finish();
    const p = await prepare(img, plate, media, fieldReady);
    if (done) { p?.finish(); return; }            // 준비하는 사이 끝났다(화면 전환·움직임 줄이기)
    if (!p) return finish();
    print = p;
    start();
  }).catch(() => finish());
  // 검증용 손잡이(화면 캡처 시점 맞추기): 상태와 시작 시각
  window.__inkQgis = { finish, get state() { return done ? 'done' : began ? 'running' : 'waiting'; }, get t0() { return startedAt; } };
}

try { mount(); } catch (e) { console.warn('ink-qgis', e); reveal(); }
