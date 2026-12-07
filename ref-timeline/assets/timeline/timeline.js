/*
  의뢰 섹션 스크롤 진행 타임라인(12/7 시안). timeline.css와 짝.
  기법: MengTo/Skills scroll-progress-timeline(MIT, f66477f) — 첫 점과 마지막 점의 가운데를 재고,
  화면 높이 52% 지점(기준점)이 그 사이 어디에 있는지를 0~1로 바꿔 채움 선의 scaleY로 쓴다.
  기준점이 지난 점이 「지금 단계」, 그 앞은 「지난 단계」. 읽기·쓰기는 requestAnimationFrame 한 번에 모은다.
*/
(() => {
  const wraps = [...document.querySelectorAll('[data-timeline]')];
  if (!wraps.length) return;
  const reduce = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const ANCHOR = 0.52;   // 기준점: 화면 위에서 52%(데모와 같은 값)

  const items = wraps.map(wrap => {
    const steps = [...wrap.querySelectorAll('.tl__step')];
    const dots = steps.map(s => s.querySelector('.tl__dot'));
    const rail = wrap.querySelector('.tl__rail');
    if (!steps.length || dots.some(d => !d) || !rail) return null;
    wrap.classList.add('is-live');
    return { wrap, steps, dots, rail };
  }).filter(Boolean);
  if (!items.length) return;

  let queued = false;
  function render() {
    queued = false;
    const anchor = innerHeight * ANCHOR;
    for (const { wrap, steps, dots, rail } of items) {
      // 읽기
      const top = wrap.getBoundingClientRect().top;
      const centers = dots.map(d => { const r = d.getBoundingClientRect(); return r.top + r.height / 2; });
      const first = centers[0], last = centers[centers.length - 1];
      let progress, current;
      if (reduce.matches) { progress = 1; current = -1; }   // 다 채운 정지 상태: 모든 단계가 지난 단계
      else {
        progress = Math.min(1, Math.max(0, (anchor - first) / Math.max(1, last - first)));
        current = 0;
        // 1px 허용: 스크롤 위치가 정수로 반올림돼 선 머리가 점에 닿았는데도 상태가 한 칸 늦는 일을 막는다
        centers.forEach((c, i) => { if (anchor >= c - 1) current = i; });
      }
      // 쓰기
      rail.style.top = `${(first - top).toFixed(1)}px`;
      rail.style.height = `${Math.max(0, last - first).toFixed(1)}px`;
      wrap.style.setProperty('--tl-p', progress.toFixed(4));
      steps.forEach((step, i) => {
        const done = current === -1 || i < current;
        step.classList.toggle('is-done', done);
        step.classList.toggle('is-current', i === current);
        if (i === current) step.setAttribute('aria-current', 'step');
        else step.removeAttribute('aria-current');
      });
    }
  }
  const request = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };

  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request);
  addEventListener('load', request);
  reduce.addEventListener?.('change', request);
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(request); items.forEach(it => ro.observe(it.wrap)); }
  document.fonts?.ready.then(request);
  render();
})();
