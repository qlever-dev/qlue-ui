import * as d3 from 'd3';
import type { PetrimapsRenderConfig } from 'sparql-results';
import type { Editor } from '../editor/init';
import { getLatestCacheStats } from '../query_analysis/init';
import type { QlueLsServiceConfig } from '../types/backend';
import type { Head, Meta } from '../types/lsp_messages';
import type { Binding } from '../types/rdf';
import { startForest, stopForest } from './forest';

export function clearQueryStats() {
  document.getElementById('resultSize')!.innerText = '?';
  document.getElementById('queryTimeTotal')!.innerText = '0';
  document.getElementById('queryTimeCompute')!.innerText = '0';
  document.getElementById('queryTimeComputeContainer')!.classList.add('hidden');
  document.getElementById('cacheStatsContainer')!.classList.add('hidden');
}

/**
 * Shows how many operations of the latest query were read from the cache.
 * Stays hidden if there is no query execution tree (e.g. not a QLever engine).
 */
export function showCacheStats() {
  const stats = getLatestCacheStats();
  if (stats == null) return;
  const cached = stats.cachedNotPinned > 0;
  document.getElementById('cacheStatsLabel')!.innerText = cached
    ? `${stats.cachedNotPinned} cached`
    : 'Nothing was cached';
  document.getElementById('cacheStatsIconCached')!.classList.toggle('hidden', !cached);
  document.getElementById('cacheStatsIconNotCached')!.classList.toggle('hidden', cached);
  const operations = (n: number) => `${n} ${n === 1 ? 'operation was' : 'operations were'}`;
  document.getElementById('cacheStatsPinned')!.innerText = operations(stats.cachedPinned);
  document.getElementById('cacheStatsNotPinned')!.innerText = operations(stats.cachedNotPinned);
  document.getElementById('cacheStatsComputed')!.innerText = operations(stats.computed);
  document.getElementById('cacheStatsContainer')!.classList.remove('hidden');
}

export function showQueryMetaData(meta: Meta) {
  showResultsSize(meta['result-size-total']);
  if (meta['query-time-ms']) {
    document.getElementById('queryTimeComputeContainer')!.classList.remove('hidden');
    document.getElementById('queryTimeCompute')!.innerText =
      `${meta['query-time-ms'].toLocaleString('en-US')}ms`;
  }
}

export function showResultsSize(size: number) {
  const sizeEl = document.getElementById('resultSize')!;
  sizeEl.classList.add('normal-nums');
  sizeEl.classList.remove('tabular-nums');
  sizeEl.innerText = size.toLocaleString('en-US');
}

export function hideReloadingAnimation() {
  const resultReloadingAnimation = document.getElementById('resultReloadingAnimation')!;
  resultReloadingAnimation.classList.add('hidden');
  resultReloadingAnimation.classList.remove('flex');
}

export function showReloadingAnimation() {
  const resultReloadingAnimation = document.getElementById('resultReloadingAnimation')!;
  resultReloadingAnimation.classList.remove('hidden');
  resultReloadingAnimation.classList.add('flex');
}

export function showLoadingScreen() {
  const resultsContainer = document.getElementById('results') as HTMLSelectElement;
  const resultsTableContainer = document.getElementById(
    'resultsTableContainer'
  ) as HTMLSelectElement;
  const resultsLoadingScreen = document.getElementById('resultsLoadingScreen') as HTMLSelectElement;
  const resultsError = document.getElementById('resultsError') as HTMLSelectElement;
  const askResult = document.getElementById('askResult') as HTMLElement;
  askResult.classList.add('hidden');
  resultsTableContainer.classList.add('hidden');
  resultsContainer.classList.remove('hidden');
  resultsLoadingScreen.classList.remove('hidden');
  resultsError.classList.add('hidden');
  startForest();

  // Bring the animation into view if the query takes long enough to watch it.
  setTimeout(() => {
    if (!resultsLoadingScreen.classList.contains('hidden')) {
      resultsLoadingScreen.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, 300);
}

export function hideLoadingScreen() {
  const resultsLoadingScreen = document.getElementById('resultsLoadingScreen') as HTMLSelectElement;

  resultsLoadingScreen.classList.add('hidden');
  stopForest();
}

// Hides the loading screen and shows the results container.
// Also scrolles to the results container.
export function showResults() {
  const resultsTableContainer = document.getElementById(
    'resultsTableContainer'
  ) as HTMLSelectElement;
  hideLoadingScreen();
  resultsTableContainer.classList.remove('hidden');
}

export function scrollToResults() {
  const resultsContainer = document.getElementById('results') as HTMLSelectElement;
  window.scrollTo({
    top: resultsContainer.offsetTop + 10,
    behavior: 'smooth',
  });
}

export function extractIriLabel(iri: string): string {
  try {
    const url = new URL(iri);

    // Priority 1: Fragment
    if (url.hash && url.hash.length > 1) {
      return url.hash.slice(1);
    }

    // Priority 2 & 3: Last non-empty path segment (handles trailing slashes)
    const pathSegments = url.pathname.split('/').filter((segment) => segment.length > 0);
    if (pathSegments.length > 0) {
      return pathSegments[pathSegments.length - 1];
    }

    // Priority 5: Fallback to domain only
    return url.hostname;
  } catch {
    // Fallback for malformed URLs: return original
    return iri;
  }
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif', 'tiff'];

export function isImageUrl(url: string): boolean {
  try {
    const { pathname } = new URL(url);
    const ext = pathname.split('.').pop()?.toLowerCase();
    return ext !== undefined && IMAGE_EXTENSIONS.includes(ext);
  } catch {
    return false;
  }
}

export function startQueryTimer(): d3.Timer {
  const timerEl = document.getElementById('queryTimeTotal')!;
  timerEl.classList.remove('normal-nums');
  timerEl.classList.add('tabular-nums');
  const timer = d3.timer((elapsed) => {
    timerEl.innerText = `${elapsed.toLocaleString('en-US')}ms`;
  });
  return timer;
}

export function stopQueryTimer(timer: d3.Timer) {
  const timerEl = document.getElementById('queryTimeTotal')!;
  timerEl.classList.add('normal-nums');
  timerEl.classList.remove('tabular-nums');
  timer.stop();
}

export function escapeHtml(text: string): string {
  const escapeMap: Record<string, string> = {
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return text.replace(/[<>&"']/g, (char) => escapeMap[char] ?? char);
}

// Show "Map view" button if the last column contains a WKT string otherwise.
export async function showMapViewButton(
  editor: Editor,
  head: Head,
  bindings: Binding[],
  renderConfig: PetrimapsRenderConfig | null
) {
  const mapViewButton = document.getElementById('mapViewButton') as HTMLAnchorElement;
  if (lastBindingIsWKTliteral(head, bindings) || renderConfig != null) {
    const backend = (await editor.languageClient.sendRequest(
      'qlueLs/getBackend',
      {}
    )) as QlueLsServiceConfig;
    const mapViewBaseUrl = backend.additionalData.mapViewUrl ?? 'https://qlever.dev/petrimaps/';
    mapViewButton?.classList.remove('hidden');
    mapViewButton?.classList.add('flex');
    const query: string = editor.getContent();
    const URLSearchParams = buildURLSearchParams(backend.url, query, renderConfig);

    mapViewButton.href = `${mapViewBaseUrl}?${URLSearchParams}`;
    return;
  }
  mapViewButton?.classList.add('hidden');
  mapViewButton?.classList.remove('flex');
}

function buildURLSearchParams(
  backend: string,
  query: string,
  renderConfig: PetrimapsRenderConfig | null
): URLSearchParams {
  if (renderConfig) {
    return new URLSearchParams({
      backend,
      cfg: JSON.stringify({
        query,
        layers: renderConfig?.layers,
      }),
    });
  }
  return new URLSearchParams({
    backend,
    query,
  });
}

function lastBindingIsWKTliteral(head: Head, bindings: Binding[]): boolean {
  const n_rows = bindings.length;
  const last_col_var = head.vars[head.vars.length - 1];
  if (n_rows > 0 && last_col_var in bindings[0]) {
    const binding = bindings[0][last_col_var];
    return (
      binding.type === 'literal' &&
      binding.datatype === 'http://www.opengis.net/ont/geosparql#wktLiteral'
    );
  }
  return false;
}

export type QueryStatus = 'idle' | 'running' | 'canceling';
