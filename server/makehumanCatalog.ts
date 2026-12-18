import * as cheerio from 'cheerio';
import fs from 'fs';
import path from 'path';
import type {
  AssetSlot,
  MakeHumanAsset,
  MakeHumanDocPage,
  MakeHumanPack,
} from '../src/types/makehuman.ts';

const BASE_DOCS_URL = 'https://static.makehumancommunity.org';
const ASSETPACKS_INDEX_URL = `${BASE_DOCS_URL}/assets/assetpacks.html`;
const CACHE_DIR = path.resolve(process.cwd(), '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'makehuman-catalog.json');

interface CachedCatalog {
  syncedAt: string;
  packs: MakeHumanPack[];
  assets: MakeHumanAsset[];
  docs: MakeHumanDocPage[];
}

let memoryCache: CachedCatalog | null = null;
let syncInFlight: Promise<CachedCatalog> | null = null;

function inferSlot(packSlug: string, assetType: string, assetName: string): AssetSlot {
  const slug = packSlug.toLowerCase();
  const type = assetType.toLowerCase();
  const name = assetName.toLowerCase();

  if (slug.startsWith('hair') || slug === 'haireditor' || slug === 'system_hair_materials01' || type === 'hair') {
    return 'hair';
  }
  if (type === 'eyes' || name.includes('eye') && !name.includes('eyebrow') && !name.includes('eyelash') && slug === 'makehuman_system_assets') {
    return 'eyes';
  }
  if (slug.startsWith('eyebrow') || type === 'eyebrows' || name.includes('eyebrow')) {
    return 'eyebrows';
  }
  if (slug.startsWith('eyelash') || type === 'eyelashes' || name.includes('eyelash')) {
    return 'eyelashes';
  }
  if (slug.startsWith('skins') || type === 'skin' || name.includes('skin')) {
    return 'skin';
  }
  if (slug.startsWith('shirts') || name.includes('shirt') || name.includes('sweater') || name.includes('top') || name.includes('hoodie') || name.includes('jacket') || name.includes('coat') || name.includes('tunic') || name.includes('vest') || name.includes('cardigan') || name.includes('blouse')) {
    return 'top';
  }
  if (slug.startsWith('pants') || slug.startsWith('skirts') || name.includes('pant') || name.includes('trouser') || name.includes('jeans') || name.includes('skirt') || name.includes('shorts') || name.includes('trunks')) {
    return 'bottom';
  }
  if (slug.startsWith('dress') || slug.startsWith('suits') || name.includes('dress') || name.includes('gown') || name.includes('suit') || name.includes('robe') || name.includes('uniform')) {
    return 'dress_suit';
  }
  if (slug.startsWith('shoes') || slug === 'underwear04' || name.includes('shoe') || name.includes('boot') || name.includes('sneaker') || name.includes('sandal') || name.includes('heel') || name.includes('sock')) {
    return 'shoes';
  }
  if (slug.startsWith('hats') || slug.startsWith('masks') || name.includes('hat') || name.includes('cap') || name.includes('helmet') || name.includes('mask') || name.includes('crown') || name.includes('hood')) {
    return 'hat';
  }
  if (slug.startsWith('glasses') || name.includes('glass') || name.includes('goggle') || name.includes('monocle') || name.includes('visor')) {
    return 'glasses';
  }
  if (slug.startsWith('bodyparts') || name.includes('horn') || name.includes('tail') || name.includes('wing') || name.includes('beard') || name.includes('moustache') || name.includes('mustache') || name.includes('nail') || name.includes('fang') || name.includes('ear')) {
    return 'bodyparts';
  }
  if (slug.startsWith('equipment') || slug.startsWith('gloves') || name.includes('sword') || name.includes('axe') || name.includes('bow') || name.includes('bag') || name.includes('backpack') || name.includes('glove') || name.includes('weapon') || name.includes('staff') || name.includes('shield') || name.includes('gun') || name.includes('rifle') || name.includes('knife')) {
    return 'equipment';
  }
  if (slug.startsWith('poses') || type === 'pose') {
    return 'pose';
  }
  if (
    slug.startsWith('animal') ||
    slug.startsWith('arms') ||
    slug.startsWith('cheek') ||
    slug.startsWith('ears') ||
    slug.startsWith('hands') ||
    slug.startsWith('nose') ||
    slug.startsWith('visemes') ||
    slug.startsWith('faceunits') ||
    type === 'target'
  ) {
    return 'target';
  }
  if (type === 'clothes') {
    if (name.includes('hair') || name.includes('ponytail') || name.includes('braid') || name.includes('bob') || name.includes('bangs') || name.includes('mohawk')) {
      return 'hair';
    }
    return 'top';
  }
  return 'other';
}

function tokenizeKeywords(str: string): string[] {
  return Array.from(
    new Set(
      str
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  );
}

function extractNodeId(url: string): string | null {
  const match = url.match(/\/node\/(\d+)/);
  return match ? match[1] : null;
}

function buildAssetCode(packSlug: string, assetName: string, nodeId: string | null, index: number): string {
  if (nodeId) {
    return `MH-NODE-${nodeId}`;
  }
  if (packSlug === 'makehuman_system_assets') {
    const clean = assetName.replace(/[^a-zA-Z0-9]+/g, '-').toUpperCase().slice(0, 18);
    return `MH-SYS-${clean}`;
  }
  const packTag = packSlug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return `MH-${packTag}-${String(index + 1).padStart(3, '0')}`;
}

async function fetchHtml(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'MPFB2-Asset-Studio/1.0 (+https://static.makehumancommunity.org)',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

const DOC_PAGES_TO_INDEX: { slug: string; path: string; section: string }[] = [
  { slug: 'mpfb_overview', path: '/mpfb.html', section: 'MPFB2 Visão Geral' },
  { slug: 'mpfb_docs_index', path: '/mpfb/docs.html', section: 'Documentação MPFB2' },
  { slug: 'mpfb_getting_started', path: '/mpfb/docs/getting_started.html', section: 'Primeiros Passos' },
  { slug: 'mpfb_assets', path: '/mpfb/docs/assets.html', section: 'Sistema de Assets' },
  { slug: 'mpfb_basemesh', path: '/mpfb/docs/assets/concept_basemesh_and_helpers.html', section: 'Basemesh & Helpers' },
  { slug: 'mpfb_targets', path: '/mpfb/docs/assets/concept_targets.html', section: 'Targets & Blendshapes' },
  { slug: 'mpfb_clothes_hair', path: '/mpfb/docs/assets/concept_clothes_hair_bodyparts.html', section: 'Roupas, Cabelo e Bodyparts' },
  { slug: 'mpfb_proxies', path: '/mpfb/docs/assets/concept_proxymeshes.html', section: 'Proxies e Topologias' },
  { slug: 'mpfb_materials', path: '/mpfb/docs/materials.html', section: 'Materiais (MHMat / Skin / Eye)' },
  { slug: 'mpfb_characters', path: '/mpfb/docs/characters.html', section: 'Criação de Personagens' },
  { slug: 'mpfb_rigging', path: '/mpfb/docs/rigging_posing.html', section: 'Rigging e Poses' },
  { slug: 'mpfb_mhm_import', path: '/mpfb/docs/makehuman/importing_via_mhm.html', section: 'Importação via MHM' },
  { slug: 'assets_download', path: '/assets/downloadassets.html', section: 'Download de Assets' },
  { slug: 'assets_packs_faq', path: '/assets/assetpacks/faq.html', section: 'FAQ de Asset Packs' },
];

async function scrapeDocPage(entry: { slug: string; path: string; section: string }): Promise<MakeHumanDocPage | null> {
  const url = `${BASE_DOCS_URL}${entry.path}`;
  try {
    const html = await fetchHtml(url);
    const $ = cheerio.load(html);
    const article = $('article').first();
    const title = article.find('h1').first().text().trim() || entry.section;

    const headings: string[] = [];
    article.find('h2, h3').each((_, el) => {
      const text = $(el).clone().children('span').remove().end().text().trim();
      if (text) headings.push(text);
    });

    const links: { label: string; url: string }[] = [];
    article.find('a[href]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const label = $(el).text().trim();
      if (!href || href.startsWith('#') || href.startsWith('javascript:') || !label) return;
      const fullUrl = href.startsWith('http')
        ? href
        : href.startsWith('/')
          ? `${BASE_DOCS_URL}${href}`
          : `${BASE_DOCS_URL}/mpfb/docs/${href}`;
      links.push({ label, url: fullUrl });
    });

    const paragraphs: string[] = [];
    article.find('p, li').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text && text.length > 10) {
        paragraphs.push(text);
      }
    });

    const contentText = paragraphs.join('\n').slice(0, 6000);
    const summary = paragraphs[0] || `Documentação oficial ${title}`;

    return {
      slug: entry.slug,
      title,
      section: entry.section,
      url,
      summary,
      headings,
      contentText,
      links: links.slice(0, 20),
    };
  } catch (err) {
    console.warn(`[MakeHuman] Falha ao indexar doc ${url}:`, (err as Error).message);
    return null;
  }
}

function categoryFromSectionHeading(heading: string): { category: string; license: string } {
  const lower = heading.toLowerCase();
  const license = lower.includes('cc-by') ? 'CC-BY' : 'CC0';
  if (lower.includes('system')) return { category: 'System', license };
  if (lower.includes('target')) return { category: 'Targets', license };
  if (lower.includes('pose')) return { category: 'Poses', license };
  if (lower.includes('material')) return { category: 'Materials', license };
  if (lower.includes('functional')) return { category: 'Functional', license };
  return { category: 'Meshes', license };
}

export async function syncMakeHumanCatalog(): Promise<CachedCatalog> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    console.log('[MakeHuman] Conectando à documentação oficial em static.makehumancommunity.org...');
    const indexHtml = await fetchHtml(ASSETPACKS_INDEX_URL);
    const $index = cheerio.load(indexHtml);

    const packLinks: { slug: string; title: string; path: string; category: string; license: string; shortDesc: string }[] = [];
    const seenSlugs = new Set<string>();

    let currentCategory = 'Meshes';
    let currentLicense = 'CC0';

    $index('article p, article ul').each((_, el) => {
      const tag = el.tagName?.toLowerCase();
      if (tag === 'p') {
        const text = $index(el).text().trim();
        if (text.includes('shared under') || text.includes('Functional asset packs')) {
          const parsed = categoryFromSectionHeading(text);
          currentCategory = parsed.category;
          currentLicense = parsed.license;
        }
      } else if (tag === 'ul') {
        $index(el)
          .find('li a[href^="/assets/assetpacks/"]')
          .each((__, aEl) => {
            const href = $index(aEl).attr('href') || '';
            if (!href.endsWith('.html') || href.includes('faq.html') || href.includes('release_')) {
              return;
            }
            const slug = path.basename(href, '.html');
            if (seenSlugs.has(slug)) return;
            seenSlugs.add(slug);

            const title = $index(aEl).text().trim();
            const fullLiText = $index(aEl).parent().text().trim();
            const shortDesc = fullLiText.replace(title, '').replace(/^[:,\s-]+/, '').trim();

            packLinks.push({
              slug,
              title,
              path: href,
              category: currentCategory,
              license: currentLicense,
              shortDesc,
            });
          });
      }
    });

    const packs: MakeHumanPack[] = [];
    const assets: MakeHumanAsset[] = [];

    await runWithConcurrency(packLinks, 8, async (packEntry) => {
      const docUrl = `${BASE_DOCS_URL}${packEntry.path}`;
      try {
        const html = await fetchHtml(docUrl);
        const $ = cheerio.load(html);
        const article = $('article').first();
        const firstP = article.find('p').first();
        const description = firstP.text().replace(/\s+/g, ' ').trim() || packEntry.shortDesc;

        const mirrorLinks: string[] = [];
        firstP.find('a[href]').each((_, aEl) => {
          const href = $(aEl).attr('href');
          if (href) mirrorLinks.push(href);
        });
        const sizeMatch = description.match(/\(([^)]*(?:mb|kb|gb))\)/i);
        const sizeLabel = sizeMatch ? sizeMatch[1] : '';

        const packAssets: MakeHumanAsset[] = [];
        const rows = article.find('table tbody tr');
        rows.each((rowIdx, tr) => {
          const tds = $(tr).find('td');
          if (tds.length < 5) return;

          const assetType = $(tds[0]).text().trim() || 'asset';
          const imgEl = $(tds[1]).find('img').first();
          const thumbSrc = imgEl.attr('src') || '';
          const rawName = $(tds[2]).text().trim();
          const assetName = rawName || thumbSrc.replace(/\.png$/i, '');
          const author = $(tds[3]).text().trim() || 'MakeHuman Community';
          const sourceLink = $(tds[4]).find('a').attr('href') || docUrl;
          const license = (tds[5] ? $(tds[5]).text().trim() : '') || packEntry.license;

          if (!assetName) return;

          const nodeId = extractNodeId(sourceLink);
          const code = buildAssetCode(packEntry.slug, assetName, nodeId, rowIdx);
          const slot = inferSlot(packEntry.slug, assetType, assetName);
          const thumbnailFile = thumbSrc.replace(/^\//, '');
          const thumbnailUrl = thumbnailFile
            ? `${BASE_DOCS_URL}/assets/assetpacks/${thumbnailFile}`
            : '';

          const keywords = tokenizeKeywords(
            `${assetName} ${packEntry.slug} ${packEntry.title} ${packEntry.shortDesc} ${assetType} ${slot} ${author}`
          );

          packAssets.push({
            id: `${packEntry.slug}::${assetName}::${rowIdx}`,
            code,
            nodeId,
            name: assetName,
            assetType,
            slot,
            packSlug: packEntry.slug,
            packTitle: packEntry.title,
            packDescription: packEntry.shortDesc || description,
            author,
            license,
            sourceUrl: sourceLink,
            docUrl,
            zipUrl: mirrorLinks[0] || '',
            thumbnailFile,
            thumbnailUrl,
            keywords,
          });
        });

        packs.push({
          slug: packEntry.slug,
          title: packEntry.title,
          category: packEntry.category,
          license: packEntry.license,
          description: packEntry.shortDesc || description,
          docUrl,
          zipMirror1: mirrorLinks[0] || '',
          zipMirror2: mirrorLinks[1] || '',
          sizeLabel,
          assetCount: packAssets.length,
        });

        assets.push(...packAssets);
      } catch (err) {
        console.warn(`[MakeHuman] Falha ao carregar pack ${packEntry.slug}:`, (err as Error).message);
      }
    });

    packs.sort((a, b) => a.slug.localeCompare(b.slug));

    const docResults = await runWithConcurrency(DOC_PAGES_TO_INDEX, 6, (docEntry) =>
      scrapeDocPage(docEntry)
    );
    const docs = docResults.filter((d): d is MakeHumanDocPage => d !== null);

    const payload: CachedCatalog = {
      syncedAt: new Date().toISOString(),
      packs,
      assets,
      docs,
    };

    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(CACHE_FILE, JSON.stringify(payload), 'utf-8');
    } catch (writeErr) {
      console.warn('[MakeHuman] Não foi possível gravar cache em disco:', (writeErr as Error).message);
    }

    memoryCache = payload;
    console.log(
      `[MakeHuman] Catálogo sincronizado: ${assets.length} assets em ${packs.length} packs e ${docs.length} páginas de documentação.`
    );
    return payload;
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}

export async function getMakeHumanCatalog(): Promise<CachedCatalog> {
  if (memoryCache && memoryCache.assets.length > 0) {
    return memoryCache;
  }

  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as CachedCatalog;
      if (parsed && Array.isArray(parsed.assets) && parsed.assets.length > 0) {
        memoryCache = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore corrupt cache and resync live
  }

  return await syncMakeHumanCatalog();
}

export function searchCatalogCandidates(
  assets: MakeHumanAsset[],
  slot: AssetSlot,
  queryTokens: string[],
  limit = 16
): MakeHumanAsset[] {
  const slotPool = assets.filter((a) => {
    if (slot === 'dress_suit') {
      return a.slot === 'dress_suit' || a.slot === 'top';
    }
    if (slot === 'top') {
      return a.slot === 'top' || a.slot === 'dress_suit';
    }
    if (slot === 'bottom') {
      return a.slot === 'bottom' || a.slot === 'dress_suit';
    }
    return a.slot === slot;
  });

  const pool = slotPool.length > 0 ? slotPool : assets;

  const scored = pool.map((asset) => {
    let score = asset.slot === slot ? 6 : 1;
    const nameLower = asset.name.toLowerCase();
    const packLower = asset.packDescription.toLowerCase();

    for (const token of queryTokens) {
      if (!token) continue;
      if (nameLower.includes(token)) score += 10;
      if (asset.keywords.includes(token)) score += 5;
      if (packLower.includes(token)) score += 3;
    }

    if (asset.packSlug === 'makehuman_system_assets') {
      score += 1;
    }
    if (asset.license === 'CC0') {
      score += 0.5;
    }

    return { asset, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.asset);
}
