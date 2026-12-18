import { useEffect, useState } from 'react';
import { ExternalLink, Search, Download } from 'lucide-react';
import type { MakeHumanAsset, MakeHumanPack } from '../types/makehuman.ts';
import { AssetThumb } from './AssetThumb.tsx';

interface CatalogBrowserProps {
  packs: MakeHumanPack[];
  slotCounts: Record<string, number>;
  totalAssets: number;
}

const SLOT_FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'hair', label: 'Cabelo' },
  { id: 'top', label: 'Partes Superiores' },
  { id: 'bottom', label: 'Calças e Saias' },
  { id: 'dress_suit', label: 'Vestidos e Trajes' },
  { id: 'shoes', label: 'Calçados' },
  { id: 'hat', label: 'Chapéus e Máscaras' },
  { id: 'glasses', label: 'Óculos' },
  { id: 'bodyparts', label: 'Partes Extras' },
  { id: 'equipment', label: 'Equipamentos' },
  { id: 'eyes', label: 'Olhos' },
  { id: 'eyebrows', label: 'Sobrancelhas' },
  { id: 'skin', label: 'Peles' },
  { id: 'target', label: 'Targets' },
  { id: 'pose', label: 'Poses' },
];

export function CatalogBrowser({ packs, slotCounts, totalAssets }: CatalogBrowserProps) {
  const [query, setQuery] = useState('');
  const [slot, setSlot] = useState('all');
  const [pack, setPack] = useState('all');
  const [license, setLicense] = useState('ALL');
  const [items, setItems] = useState<MakeHumanAsset[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const limit = 36;

  useEffect(() => {
    setOffset(0);
  }, [query, slot, pack, license]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      q: query,
      slot,
      pack,
      license,
      limit: String(limit),
      offset: String(offset),
    });

    fetch(`/api/makehuman/assets?${params.toString()}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Falha ao consultar catálogo de assets.');
        return res.json();
      })
      .then((data: { items: MakeHumanAsset[]; total: number }) => {
        if (cancelled) return;
        setItems(data.items);
        setTotalFiltered(data.total);
      })
      .catch((err) => {
        if (cancelled) return;
        setError((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query, slot, pack, license, offset]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight">
            Catálogo Oficial MakeHuman & MPFB2
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Indexação direta de <span className="font-mono text-slate-200">{totalAssets}</span> assets distribuídos em{' '}
            <span className="font-mono text-slate-200">{packs.length}</span> pacotes oficiais da comunidade MakeHuman.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, código MH-NODE ou autor..."
              className="w-72 pl-9 pr-3 py-2 text-sm rounded-lg bg-[#121821] border border-slate-800 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={pack}
            onChange={(e) => setPack(e.target.value)}
            aria-label="Filtrar por Asset Pack"
            className="px-3 py-2 text-sm rounded-lg bg-[#121821] border border-slate-800 text-slate-200 focus:outline-none focus:border-amber-500"
          >
            <option value="all">Todos os Packs ({packs.length})</option>
            {packs.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.title} ({p.assetCount})
              </option>
            ))}
          </select>

          <select
            value={license}
            onChange={(e) => setLicense(e.target.value)}
            aria-label="Filtrar por Licença"
            className="px-3 py-2 text-sm rounded-lg bg-[#121821] border border-slate-800 text-slate-200 focus:outline-none focus:border-amber-500"
          >
            <option value="ALL">Todas Licenças</option>
            <option value="CC0">CC0 (Domínio Público)</option>
            <option value="CC-BY">CC-BY</option>
          </select>
        </div>
      </div>

      {/* Slot Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-lg bg-[#10151C] border border-slate-800/80">
        {SLOT_FILTERS.map((f) => {
          const count = f.id === 'all' ? totalAssets : slotCounts[f.id] || 0;
          if (f.id !== 'all' && count === 0) return null;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSlot(f.id)}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                slot === f.id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
              }`}
            >
              {f.label} <span className="font-mono opacity-80">({count})</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-900/60 bg-red-950/30 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-800/80 bg-[#121821] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="p-10 rounded-xl border border-slate-800 bg-[#121821] text-center">
          <p className="text-sm font-medium text-slate-200">
            Nenhum asset encontrado com os filtros atuais.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSlot('all');
              setPack('all');
              setLicense('ALL');
            }}
            className="mt-3 px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
          >
            Limpar filtros
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {items.map((asset) => (
              <div
                key={asset.id}
                className="p-4 rounded-xl border border-slate-800 bg-[#121821] hover:border-slate-700 transition-colors flex gap-3.5"
              >
                <AssetThumb
                  thumbnailFile={asset.thumbnailFile}
                  alt={asset.name}
                  sizeClass="w-16 h-16"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
                    <span className="truncate">{asset.code}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-slate-400 truncate">{asset.packSlug}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-100 truncate mt-0.5" title={asset.name}>
                    {asset.name}
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-1 truncate">
                    <span>{asset.assetType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{asset.author}</span>
                    <span aria-hidden="true">·</span>
                    <span>{asset.license}</span>
                  </div>

                  <div className="flex items-center gap-3 mt-2.5 text-xs">
                    <a
                      href={asset.docUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                    >
                      Docs <ExternalLink className="w-3 h-3" />
                    </a>
                    {asset.sourceUrl && asset.sourceUrl !== asset.docUrl && (
                      <a
                        href={asset.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
                      >
                        Node <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {asset.zipUrl && (
                      <a
                        href={asset.zipUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 ml-auto"
                      >
                        ZIP <Download className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs text-slate-400">
            <span className="font-mono">
              Exibindo {offset + 1}–{Math.min(offset + limit, totalFiltered)} de {totalFiltered}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset((prev) => Math.max(0, prev - limit))}
                className="px-3 py-1.5 rounded-md border border-slate-800 bg-[#121821] text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={offset + limit >= totalFiltered}
                onClick={() => setOffset((prev) => prev + limit)}
                className="px-3 py-1.5 rounded-md border border-slate-800 bg-[#121821] text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                Próxima
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
