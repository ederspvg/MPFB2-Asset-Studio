import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { mapCharacterToMakeHuman } from './server/characterMapper.ts';
import { getMakeHumanCatalog, syncMakeHumanCatalog } from './server/makehumanCatalog.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Warm up MakeHuman catalog in background on startup
  getMakeHumanCatalog().catch((err) => {
    console.warn('[MakeHuman] Warmup inicial falhou:', (err as Error).message);
  });

  app.get('/api/makehuman/status', async (_req, res) => {
    try {
      const catalog = await getMakeHumanCatalog();
      const slotCounts: Record<string, number> = {};
      for (const asset of catalog.assets) {
        slotCounts[asset.slot] = (slotCounts[asset.slot] || 0) + 1;
      }
      res.json({
        syncedAt: catalog.syncedAt,
        source: 'https://static.makehumancommunity.org',
        totalAssets: catalog.assets.length,
        totalPacks: catalog.packs.length,
        totalDocs: catalog.docs.length,
        packs: catalog.packs,
        slotCounts,
      });
    } catch (err) {
      res.status(502).json({
        error: `Falha ao conectar à documentação oficial do MakeHuman: ${(err as Error).message}`,
      });
    }
  });

  app.post('/api/makehuman/sync', async (_req, res) => {
    try {
      const catalog = await syncMakeHumanCatalog();
      const slotCounts: Record<string, number> = {};
      for (const asset of catalog.assets) {
        slotCounts[asset.slot] = (slotCounts[asset.slot] || 0) + 1;
      }
      res.json({
        syncedAt: catalog.syncedAt,
        source: 'https://static.makehumancommunity.org',
        totalAssets: catalog.assets.length,
        totalPacks: catalog.packs.length,
        totalDocs: catalog.docs.length,
        packs: catalog.packs,
        slotCounts,
      });
    } catch (err) {
      res.status(502).json({
        error: `Erro ao sincronizar catálogo MakeHuman: ${(err as Error).message}`,
      });
    }
  });

  app.get('/api/makehuman/assets', async (req, res) => {
    try {
      const catalog = await getMakeHumanCatalog();
      const q = String(req.query.q || '').trim().toLowerCase();
      const slot = String(req.query.slot || '').trim().toLowerCase();
      const pack = String(req.query.pack || '').trim().toLowerCase();
      const license = String(req.query.license || '').trim().toUpperCase();
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const limit = Math.min(120, Math.max(1, Number(req.query.limit) || 48));

      let filtered = catalog.assets;

      if (slot && slot !== 'all') {
        filtered = filtered.filter((a) => a.slot.toLowerCase() === slot);
      }
      if (pack && pack !== 'all') {
        filtered = filtered.filter((a) => a.packSlug.toLowerCase() === pack);
      }
      if (license && license !== 'ALL') {
        filtered = filtered.filter((a) => a.license.toUpperCase() === license);
      }
      if (q) {
        const terms = q.split(/\s+/).filter(Boolean);
        filtered = filtered.filter((a) => {
          const hay = `${a.name} ${a.code} ${a.packSlug} ${a.author} ${a.assetType} ${a.packDescription}`.toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
      }

      res.json({
        total: filtered.length,
        offset,
        limit,
        items: filtered.slice(offset, offset + limit),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/makehuman/docs', async (_req, res) => {
    try {
      const catalog = await getMakeHumanCatalog();
      res.json({
        syncedAt: catalog.syncedAt,
        docs: catalog.docs,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Safe static thumbnail proxy from static.makehumancommunity.org
  app.get('/api/makehuman/thumb', async (req, res) => {
    const file = String(req.query.file || '').trim();
    if (!file || !/^[a-zA-Z0-9._-]+$/.test(file) || !file.endsWith('.png')) {
      res.status(400).send('Invalid thumbnail filename');
      return;
    }
    const targetUrl = `https://static.makehumancommunity.org/assets/assetpacks/${encodeURIComponent(file)}`;
    try {
      const upstream = await fetch(targetUrl, {
        headers: { 'User-Agent': 'MPFB2-Asset-Studio/1.0' },
      });
      if (!upstream.ok) {
        res.status(404).send('Thumbnail not found');
        return;
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch {
      res.status(502).send('Thumbnail fetch failed');
    }
  });

  app.post('/api/makehuman/map-character', async (req, res) => {
    try {
      const { description, imageDataUrl } = req.body as {
        description?: string;
        imageDataUrl?: string;
      };
      const catalog = await getMakeHumanCatalog();
      const result = await mapCharacterToMakeHuman({
        description,
        imageDataUrl,
        assets: catalog.assets,
        docs: catalog.docs,
      });
      res.json(result);
    } catch (err) {
      const e = err as { statusCode?: number; message?: string };
      const message = e?.message || 'Erro interno ao mapear personagem.';
      const status =
        typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 600
          ? e.statusCode
          : message.includes('(429)')
            ? 429
            : 500;
      console.warn(`[MapCharacter] HTTP ${status}: ${message}`);
      res.status(status).json({ error: message });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build dist/index.html not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MPFB2 Asset Studio] Servidor ativo na porta ${PORT}`);
  });
}

startServer();
