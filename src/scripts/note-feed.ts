const nav = document.querySelector<HTMLElement>('[data-more-notes]');
const list = document.querySelector<HTMLElement>('.feed .timeline');
const more = nav?.querySelector<HTMLAnchorElement>('a[rel="next"]');
const feedStatus = nav?.querySelector<HTMLElement>('[role="status"]');

if (nav && list && more && feedStatus) {
  let observer: IntersectionObserver | undefined;
  let busy = false;
  let restoring = false;
  let pageNumber = 1;
  const reveal = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('just-loaded');
      reveal?.unobserve(entry.target);
    }
  }) : null;
  const seen = new Set(Array.from(list.querySelectorAll<HTMLAnchorElement>('.note-permalink'), a => a.pathname));

  const load = async (manual: boolean) => {
    if (busy || more.hidden) return;
    observer?.disconnect();
    busy = true;
    nav.setAttribute('aria-busy', 'true');
    const wait = setTimeout(() => {
      nav.dataset.waiting = '';
      more.textContent = '正在加载…';
    }, 200);
    feedStatus.textContent = '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(more.href, { signal: controller.signal, mode: 'same-origin' });
      if (!response.ok) throw new Error(String(response.status));

      // A template keeps archive scripts and offscreen media inert while parsing.
      const template = document.createElement('template');
      template.innerHTML = await response.text();
      const page = template.content;
      const notes = page.querySelectorAll<HTMLElement>('.timeline > article.note');
      const pager = page.querySelector('.notes-pagination');
      if (!notes.length || !pager) throw new Error('Invalid archive');
      const next = pager.querySelector('a[rel="next"]')?.getAttribute('href');
      if (next && !/^\/archive\/notes\/\d+\/?$/.test(next)) throw new Error('Invalid next page');

      const batch = document.createDocumentFragment();
      const additions = new Set<string>();
      for (const note of notes) {
        const path = note.querySelector('.note-permalink')?.getAttribute('href');
        if (!path || seen.has(path) || additions.has(path)) continue;
        additions.add(path);
        if (!restoring) reveal?.observe(note);
        batch.append(note);
      }
      const first = batch.firstElementChild as HTMLElement | null;
      if (!first) throw new Error('No new notes');
      list.append(batch);
      pageNumber++;
      additions.forEach(path => seen.add(path));
      if (manual && document.activeElement === more) {
        first.tabIndex = -1;
        first.focus({ preventScroll: true });
      }
      more.hidden = !next;
      if (next) more.setAttribute('href', next.endsWith('/') ? next : next + '/');
      more.textContent = '加载更早的动态';
      feedStatus.textContent = next ? '已加载 ' + seen.size + ' 条' : '已加载全部动态';
    } catch {
      more.textContent = '重新加载';
      feedStatus.textContent = '加载失败，请稍后重试';
    } finally {
      clearTimeout(wait);
      delete nav.dataset.waiting;
      clearTimeout(timeout);
      nav.removeAttribute('aria-busy');
      busy = false;
    }
  };

  more.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void load(true);
  });

  // Native back/forward cache normally keeps the entire feed. Rebuild only after eviction.
  window.addEventListener('pagehide', () => {
    if (pageNumber === 1) return;
    const link = Array.from(list.querySelectorAll<HTMLAnchorElement>('.note-permalink'))
      .find(a => a.closest('article')!.getBoundingClientRect().bottom > 0);
    history.replaceState({ ...history.state, feed: {
      pages: pageNumber, path: link?.pathname, top: link?.getBoundingClientRect().top,
    } }, '');
  });

  const saved = history.state?.feed;
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  const restore = async () => {
    restoring = true;
    try {
      while (pageNumber < saved.pages && !more.hidden) {
        const before = pageNumber;
        await load(false);
        if (before === pageNumber) break;
      }
      const link = Array.from(list.querySelectorAll<HTMLAnchorElement>('.note-permalink'))
        .find(a => a.pathname === saved.path);
      if (link) window.scrollBy(0, link.getBoundingClientRect().top - saved.top);
    } finally {
      restoring = false;
    }
  };

  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (saved && navigation?.type === 'back_forward' && !connection?.saveData) void restore();
  else if ('IntersectionObserver' in window && !connection?.saveData) {
    observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void load(false);
    }, { rootMargin: '0px 0px 420px' });
    observer.observe(nav);
  }
}
