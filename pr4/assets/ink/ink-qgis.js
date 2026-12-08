// 첫 화면 QGIS 사진의 「붓 효과」(paint-ink-on-scroll 기법, MengTo/Skills MIT를 이 그림에 맞춰 새로 짬).
//   ① 사진에서 뽑은 선화(assets/ink/qgis-boundary-ink.png)가 붓으로 그려진다 — 경계 다각형이 먼저, 번호 1→2→3→4 순서로
//   ② 경계에서 바깥으로 숲 가장자리·길·밭고랑이 번진다
//   ③ 다 마를 즈음 실제 항공사진이 다각형 안에서부터 스며 올라와 선화를 덮는다
//   ④ 끝나면 원래 <img>로 넘기고 캔버스를 지운다 — 최종 화면은 연출이 없을 때와 같은 사진
// 원래 사진은 head의 한 줄(html.ink-wait)이 첫 그림 전에 가려 둔다. 같은 줄이 준비 계산 워커(ink-worker.js)도 띄운다.
// 움직임 줄이기·스크립트 없음·캔버스 실패·디코드 실패·자동 화면 캡처(HeadlessChrome, data-motion="live"가 아니면)에서는
// 사진을 곧바로 보인다. 상태는 html의 class로만 드러난다: ink-wait(가림) → ink-run(그리는 중) → ink-done(원래 사진)
import { W, H, MW, MH, INK_MS, PHOTO_FROM, TOTAL, PHOTO_RAMP, prepareInk } from './ink-core.js';

const html = document.documentElement;
const DARK_WASH = 0.3;   // 어두운 화면의 다각형 속 물감: 밝은 화면의 30%(갈색 면이 아니라 은은한 기운)

function reveal() { html.classList.remove('ink-wait'); html.classList.add('ink-done'); }

// 워커가 없을 때(또는 실패했을 때) 메인 스레드에서 준비한다. 40ms 이하 조각으로 나눠 긴 작업을 만들지 않는다
const nextTask = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
function slicer(budget = 40) {
  let t = performance.now();
  return async () => { if (performance.now() - t > budget) { await nextTask(); t = performance.now(); } };
}
async function prepareHere() {
  const plate = new Image();
  plate.decoding = 'async';
  plate.src = new URL('./qgis-boundary-ink.png', import.meta.url).href;
  await plate.decode();
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(plate, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  return { px, ...(await prepareInk(px, slicer())) };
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

// 캔버스 두 장(사진 스밈 · 선화)을 사진 바로 뒤에 겹친다. 둘 다 사진과 같은 비율·같은 자르기(object-fit: cover)
function build(img, media, prep) {
  const fit = getComputedStyle(img);
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H; c.className = 'ink-layer'; c.setAttribute('aria-hidden', 'true');
    c.style.objectPosition = fit.objectPosition;
    return c;
  };
  const photo = layer(), ink = layer();
  const pctx = photo.getContext('2d'), ctx = ink.getContext('2d');
  if (!pctx || !ctx) return null;
  const { count, marks, arrival, cover, kinds, maskAt } = prep;
  const px = prep.px instanceof Uint8ClampedArray ? prep.px : new Uint8ClampedArray(prep.px);
  const frame = new ImageData(px, W, H);
  // 화면 색에 맞춰 칠한다: 먹은 --ink 토큰, 청록은 밝은 바탕에서 한 단계 깊게, 물감은 어두운 바탕에서 옅게.
  // 번호 원은 판의 색(흰 바탕·검은 숫자) 그대로 — 사진의 번호 원과 같은 모양이라 사진으로 넘어갈 때 뭉개지지 않는다
  const dark = html.getAttribute('data-theme') === 'dark';
  const inkRGB = tokenRGB(media, '--ink');
  const teal = dark ? [42, 209, 174] : [16, 138, 118];
  for (let k = 0; k < count; k++) {
    const o = marks[k] - 3, kind = kinds[k];
    if (kind === 0) { px[o] = inkRGB[0]; px[o + 1] = inkRGB[1]; px[o + 2] = inkRGB[2]; }
    else if (kind === 3) { px[o] = teal[0]; px[o + 1] = teal[1]; px[o + 2] = teal[2]; }
    else if (kind === 2 && dark) cover[k] = Math.round(cover[k] * DARK_WASH);
    px[o + 3] = 0;
  }
  // 사진 스밈 가림막: 낮은 해상도를 부드럽게 늘려 번진 가장자리를 만든다
  const mask = document.createElement('canvas');
  mask.width = MW; mask.height = MH;
  const mctx = mask.getContext('2d');
  if (!mctx) return null;
  const mframe = mctx.createImageData(MW, MH), mpx = mframe.data;
  // 도착 뒤 9단계에 걸쳐 차오르고 살짝 넘쳤다가 39단계에 원래 값(스킬의 젖은 → 마른 먹)
  const wet = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const t = Math.min(1, i / 9), dry = Math.max(0, 1 - i / 39); wet[i] = t * t * (3 - 2 * t) * (1 + 2.25 * dry * dry); }

  img.after(photo, ink);
  let inkStep = -1, dryInk = null;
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
          if (step >= 255) { dryInk = document.createElement('canvas'); dryInk.width = W; dryInk.height = H; dryInk.getContext('2d').drawImage(ink, 0, 0); }
        } else { ctx.clearRect(0, 0, W, H); ctx.drawImage(dryInk, 0, 0); }
        inkStep = step;
      }
      if (!masking) return;
      for (let k = 0; k < maskAt.length; k++) {
        const t = (ms - maskAt[k]) / PHOTO_RAMP;
        mpx[k * 4 + 3] = t <= 0 ? 0 : t >= 1 ? 255 : Math.round(255 * t * t * (3 - 2 * t));
      }
      mctx.putImageData(mframe, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';           // 사진이 온 자리의 먹은 걷힌다
      ctx.drawImage(mask, 0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      pctx.clearRect(0, 0, W, H);
      pctx.drawImage(mask, 0, 0, W, H);
      pctx.globalCompositeOperation = 'source-in';                // 가림막 모양대로 사진
      pctx.drawImage(img, 0, 0, W, H);
      pctx.globalCompositeOperation = 'source-over';
    },
    finish() { reveal(); photo.remove(); ink.remove(); }
  };
}

function mount() {
  const img = document.querySelector('.hero__media > img[data-ink]');
  if (!img || !html.classList.contains('ink-wait')) return reveal();   // head가 연출을 고르지 않았거나 안전 시한이 지났다
  const media = img.parentElement;
  let print = null, raf = 0, done = false, entered = false, began = false, photoReady = false;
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
    let t0 = performance.now(), last = t0;
    const tick = now => {
      // 사진이 스며 오를 차례인데 사진 디코드가 아직이면 그때까지 시계를 멈춘다(선화는 마른 채로 기다림)
      if (!photoReady && now - t0 >= PHOTO_FROM) t0 += now - last;
      last = now;
      const ms = Math.max(0, now - t0);   // 첫 프레임의 rAF 시각은 시작 시각보다 앞설 수 있다
      if (ms >= TOTAL) return finish();
      print.draw(ms);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  themeWatch.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', finish);
  io.observe(img);
  // 스킬은 「감지 + 디코드」를 기다린다. 처음 1.65초는 선화만 그리므로 선화 준비로 시작하고,
  // 사진 디코드는 나란히 기다렸다가 스밈 차례에 확인한다(실패하면 원래 사진으로)
  img.decode().then(() => { photoReady = true; }, () => finish());
  // head가 띄운 워커의 결과(window.__inkPrep). 없거나 실패하면 메인 스레드에서 준비한다
  const fromWorker = window.__inkPrep;
  delete window.__inkPrep;
  Promise.resolve(fromWorker)
    .then(d => (d && d.ok ? d : prepareHere()))
    .then(prep => {
      if (done || !html.classList.contains('ink-wait')) return finish();
      if (!prep) return finish();
      print = build(img, media, prep);
      if (!print) return finish();
      start();
    })
    .catch(() => finish());
}

try { mount(); } catch (e) { console.warn('ink-qgis', e); reveal(); }
