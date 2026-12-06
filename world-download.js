// Download independent, content-addressed parts so a failed connection retries
// only its current part. Successful parts survive reloads in browser storage.
const root = new URL('./assets/world/', import.meta.url);
const CACHE_NAME = 'htreplay-world-parts-v1';
const PART_TIMEOUT = 30000;
const CONCURRENCY = 6;

export async function createWorldDownloader(onProgress = () => {}) {
  const local = root.protocol === 'file:' || ['localhost','127.0.0.1','[::1]'].includes(root.hostname);
  const manifest = local ? null : await fetch(new URL('pack-parts.json', root), {signal: AbortSignal.timeout(15000)}).then(response => {
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('地图资源清单加载失败');
    return response.json();
  });
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME).catch(() => null);
  const queue = [];
  let active = 0;
  const progress = new Map();
  const total = Object.values(manifest || {}).reduce((sum, pack) => sum + pack.size, 0);
  let completed = 0;
  let retrying = 0;
  let lastUpdate = 0;
  function report(force = false) {
    if (!force && performance.now() - lastUpdate < 100) return;
    lastUpdate = performance.now();
    const loaded = [...progress.values()].reduce((sum, value) => sum + value, 0);
    onProgress({stage: 'download', loaded, total, completed, retrying});
  }
  function enqueue(task) {
    return new Promise((resolve, reject) => {
      queue.push({task, resolve, reject});
      pump();
    });
  }
  function pump() {
    while (active < CONCURRENCY && queue.length) {
      const {task, resolve, reject} = queue.shift();
      active++;
      task().then(resolve, reject).finally(() => { active--; pump(); });
    }
  }
  async function loadPart(part) {
    const url = new URL(part.file, root);
    const saved = await cache?.match(url).catch(() => null);
    if (saved) {
      const data = await saved.arrayBuffer();
      if (data.byteLength === part.size) {
        progress.set(part.file, part.size);
        completed++;
        report();
        return data;
      }
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      let timer;
      function resetTimer() {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), PART_TIMEOUT);
      }
      let isRetry = attempt > 0;
      if (isRetry) retrying++;
      try {
        progress.set(part.file, 0);
        report(true);
        resetTimer();
        const response = await fetch(url, {signal: controller.signal});
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = new Uint8Array(part.size);
        const reader = response.body.getReader();
        let offset = 0;
        while (true) {
          const {done,value} = await reader.read();
          if (done) break;
          resetTimer();
          if (offset + value.length > data.length) throw new Error('资源长度异常');
          data.set(value, offset);
          offset += value.length;
          progress.set(part.file, offset);
          report();
        }
        if (offset !== data.length) throw new Error('资源下载不完整');
        completed++;
        report(true);
        // Do not wait for disk writes before returning game data.
        cache?.put(url, new Response(data)).catch(() => {});
        return data;
      } catch (error) {
        if (attempt === 2) throw new Error('地图分段下载失败，请检查网络后重试。(' + part.file.split('/').pop() + ')');
      } finally {
        clearTimeout(timer);
        controller.abort();
        if (isRetry) retrying--;
      }
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  return {
    async read(name) {
      const pack = manifest?.[name];
      if (!pack) {
        const response = await fetch(new URL(name, root), {signal: AbortSignal.timeout(120000)});
        if (!response.ok) throw new Error('地图资源加载失败 (' + response.status + ')');
        return new Blob([await response.arrayBuffer()]);
      }
      const chunks = await Promise.all(pack.parts.map(part => enqueue(() => loadPart(part))));
      return new Blob(chunks);
    }
  };
}
