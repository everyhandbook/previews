// 붓 효과 준비(선화 받기·디코드·도착 시각 계산)를 메인 스레드 밖에서 한다.
// index.html head의 한 줄이 연출을 고르자마자 이 워커를 띄우므로, 사이트의 다른 스크립트·글꼴·배치 계산과 나란히 끝난다.
// 결과는 버퍼째 넘긴다(복사 없음). 실패하면 { ok: false } — ink-qgis.js가 메인 스레드에서 다시 하거나 원래 사진을 보인다.
import { W, H, prepareInk } from './ink-core.js';

(async () => {
  try {
    const res = await fetch(new URL('./qgis-boundary-ink.png', import.meta.url));
    if (!res.ok) throw new Error('plate ' + res.status);
    const bmp = await createImageBitmap(await res.blob());
    const ctx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, W, H);
    bmp.close();
    const px = ctx.getImageData(0, 0, W, H).data;
    const r = await prepareInk(px);
    postMessage({ ok: true, px, ...r }, [px.buffer, r.marks.buffer, r.arrival.buffer, r.cover.buffer, r.kinds.buffer, r.maskAt.buffer]);
  } catch (e) {
    postMessage({ ok: false, why: String(e) });
  }
})();
