import { useEffect, useState } from 'react';
import { ExternalLink, BookOpen } from 'lucide-react';
import type { MakeHumanDocPage, MakeHumanPack } from '../types/makehuman.ts';

interface DocsViewerProps {
  packs: MakeHumanPack[];
}

export function DocsViewer({ packs }: DocsViewerProps) {
  const [docs, setDocs] = useState<MakeHumanDocPage[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/makehuman/docs')
      .then((res) => res.json())
      .then((data: { docs: MakeHumanDocPage[] }) => {
        setDocs(data.docs || []);
        if (data.docs?.length) {
          setSelectedSlug(data.docs[0].slug);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const activeDoc = docs.find((d) => d.slug === selectedSlug) || docs[0];

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-5">
        <h1 className="text-2xl font-bold text-slate-100 tracking-tight">
          Documentação Oficial MPFB2 & MakeHuman
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Conteúdo indexado em tempo real de{' '}
          <a
            href="https://static.makehumancommunity.org/mpfb/docs.html"
            target="_blank"
            rel="noreferrer"
            className="text-sky-400 hover:underline"
          >
            static.makehumancommunity.org/mpfb/docs.html
          </a>{' '}
          e guias de arquitetura de assets do Blender.
        </p>
      </div>

      {loading ? (
        <div className="h-96 rounded-xl border border-slate-800 bg-[#121821] animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Sidebar list */}
          <aside className="lg:col-span-4 space-y-1.5">
            {docs.map((doc) => (
              <button
                key={doc.slug}
                type="button"
                onClick={() => setSelectedSlug(doc.slug)}
                className={`w-full text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
                  activeDoc?.slug === doc.slug
                    ? 'bg-[#161E29] border-amber-500/50 text-slate-100'
                    : 'bg-[#121821] border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-mono text-amber-400/90">{doc.section}</div>
                <div className="text-sm font-medium mt-0.5 truncate">{doc.title}</div>
              </button>
            ))}
          </aside>

          {/* Doc article viewer */}
          <div className="lg:col-span-8 space-y-6">
            {activeDoc && (
              <article className="p-6 rounded-xl border border-slate-800 bg-[#121821] space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <div className="text-xs font-mono text-amber-400">{activeDoc.section}</div>
                    <h2 className="text-xl font-bold text-slate-100 mt-1">{activeDoc.title}</h2>
                  </div>
                  <a
                    href={activeDoc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Abrir Página Original
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {activeDoc.headings.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="text-slate-500 font-medium">Tópicos:</span>
                    {activeDoc.headings.map((h, i) => (
                      <span key={h}>
                        {i > 0 && <span className="mr-2 text-slate-600" aria-hidden="true">·</span>}
                        {h}
                      </span>
                    ))}
                  </div>
                )}

                <div className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                  {activeDoc.contentText}
                </div>

                {activeDoc.links.length > 0 && (
                  <div className="pt-4 border-t border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2.5">
                      Referências Relacionadas na Documentação
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeDoc.links.slice(0, 10).map((lnk, idx) => (
                        <a
                          key={`${lnk.url}-${idx}`}
                          href={lnk.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0D1117] border border-slate-800 text-xs text-sky-400 hover:border-slate-700 truncate"
                        >
                          <span className="truncate">{lnk.label}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            )}

            {/* Asset Packs Quick Reference Table */}
            <div className="p-6 rounded-xl border border-slate-800 bg-[#121821]">
              <h3 className="text-base font-semibold text-slate-100">
                Índice Completo de Asset Packs ({packs.length})
              </h3>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                No Blender via MPFB2: acesse <span className="font-mono text-slate-200">Apply Assets → Library Settings → Load pack from zip file</span>.
              </p>
              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#0D1117] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Pack</th>
                      <th className="py-2.5 px-3 font-medium">Categoria</th>
                      <th className="py-2.5 px-3 font-medium text-right">Assets</th>
                      <th className="py-2.5 px-3 font-medium">Licença</th>
                      <th className="py-2.5 px-3 font-medium text-right">Links</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {packs.map((p) => (
                      <tr key={p.slug} className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-200">{p.title}</div>
                          <div className="text-slate-500 truncate max-w-xs">{p.description}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{p.category}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                          {p.assetCount}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-400">{p.license}</td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <a
                            href={p.docUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-400 hover:underline mr-3"
                          >
                            Docs
                          </a>
                          {p.zipMirror1 && (
                            <a
                              href={p.zipMirror1}
                              target="_blank"
                              rel="noreferrer"
                              className="text-emerald-400 hover:underline"
                            >
                              ZIP {p.sizeLabel ? `(${p.sizeLabel})` : ''}
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
