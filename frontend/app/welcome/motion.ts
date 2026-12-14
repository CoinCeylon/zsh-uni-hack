export function animateEvidence(root: HTMLElement) {
  const stage = root.querySelector<HTMLElement>('.stage');
  if (!stage) return;
  const chapters = [...root.querySelectorAll<HTMLElement>('.chapter[id]')];
  const headings = chapters.flatMap((chapter) => [...chapter.querySelectorAll('h2')]);
  if (headings.length !== 3) return;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const properties = ['--share', '--connect', '--link', '--warn', '--delivery'];
  let frame = 0;
  let lastTime: number | null = null;
  let current: number[] | null = null;
  let target: number[] = [];
  let activeChapter = -1;

  function ease(value: number) {
    const amount = Math.max(0, Math.min(1, value));
    return amount * amount * (3 - 2 * amount);
  }

  function markChapter(index: number) {
    if (index === activeChapter) return;
    chapters[activeChapter]?.removeAttribute('aria-current');
    chapters[index]?.setAttribute('aria-current', 'step');
    activeChapter = index;
  }

  function render(time: number) {
    frame = 0;
    if (!current || !stage) return;
    const elapsed = lastTime === null ? 1000 / 60 : Math.max(0, time - lastTime);
    lastTime = time;
    current = current.map((value, index) => {
      const desired = target[index];
      const settleTime = index >= 3 ? 170 : 82;
      const blend = 1 - Math.exp(-elapsed / settleTime);
      return Math.abs(value - desired) < .001 ? desired : value + (desired - value) * blend;
    });
    current.forEach((value, index) => stage.style.setProperty(properties[index], String(value)));

    const [share, connect, , warn] = current;
    markChapter(warn >= .5 ? 2 : connect >= .5 ? 1 : share >= .92 ? 0 : -1);

    if (current.some((value, index) => value !== target[index])) {
      frame = requestAnimationFrame(render);
    } else {
      lastTime = null;
    }
  }

  function updateScene() {
    if (!stage) return;
    if (reducedMotion.matches) {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      current = null;
      lastTime = null;
      markChapter(-1);
      return;
    }

    const viewport = window.innerHeight;
    const scroll = window.scrollY;
    const isNarrow = window.matchMedia('(max-width: 48rem)').matches;
    const stageTop = parseFloat(getComputedStyle(stage).top);
    const focusLine = isNarrow ? (stageTop + stage.offsetHeight + viewport) / 2 : stageTop + stage.offsetHeight / 2;
    const duration = Math.min(320, viewport * .34);
    const maximum = document.documentElement.scrollHeight - viewport;

    const ends = headings.map((element) => {
      const heading = element.getBoundingClientRect();
      return scroll + heading.top + heading.height / 2 - focusLine + duration / 2;
    });
    const hold = Math.min(160, viewport * .17);
    const reportEnd = ends[0];
    const evidenceEnd = Math.min(ends[1], maximum - hold - duration);
    const warningStart = Math.max(evidenceEnd + hold, Math.min(ends[2], maximum) - duration);
    const report = 1 + (scroll - reportEnd) / duration;
    const evidence = 1 + (scroll - evidenceEnd) / duration;
    const warning = (scroll - warningStart) / duration;
    target = [
      .84 + .16 * ease(report),
      ease(evidence),
      ease((evidence - .22) / .78),
      ease((warning - .14) / .86),
      ease((warning - .72) / .28),
    ];

    current ??= target;
    if (!frame) frame = requestAnimationFrame(render);
  }

  window.addEventListener('scroll', updateScene, { passive: true });
  window.addEventListener('resize', updateScene);
  reducedMotion.addEventListener('change', updateScene);
  let active = true;
  void document.fonts.ready.then(() => { if (active) updateScene(); });
  updateScene();
  return () => {
    active = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', updateScene);
    window.removeEventListener('resize', updateScene);
    reducedMotion.removeEventListener('change', updateScene);
  };
}
