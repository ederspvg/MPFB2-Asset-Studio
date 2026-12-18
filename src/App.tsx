import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Download,
  ExternalLink,
  ImagePlus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Wand2,
} from 'lucide-react';
import { AssetThumb } from './components/AssetThumb.tsx';
import { CatalogBrowser } from './components/CatalogBrowser.tsx';
import { CharacterViewport, type CharacterViewportHandle } from './components/CharacterViewport.tsx';
import { DocsViewer } from './components/DocsViewer.tsx';
import { SkillExporter } from './components/SkillExporter.tsx';
import type {
  CatalogSummaryResponse,
  CharacterMappingResult,
  MakeHumanAsset,
  MappedAssetMatch,
  PhenotypeConfig,
  Visual3DHints,
} from './types/makehuman.ts';
import { exportCharacterBlueprintSheetPng } from './utils/exportSheet.ts';

type ActiveTab = 'mapper' | 'catalog' | 'docs' | 'skill';

const EXAMPLE_PROMPTS: { label: string; prompt: string }[] = [
  {
    label: 'Detetive Noir (UUH)',
    prompt:
      'Investigador urbano de meia-idade no estilo The Wolf Among Us, porte atlético sólido, barba curta cerrada, sobretudo escuro com gola alta, camisa social, calça escura, chapéu fedora e sapatos de couro.',
  },
  {
    label: 'Exploradora Urbex (Arcane)',
    prompt:
      'Jovem exploradora urbana no estilo Arcane, cabelo em coque/rabo de cavalo com mechas soltas, jaqueta tática de couro marrom com capuz, calça cargo escura, botas pesadas e mochila de expedição.',
  },
  {
    label: 'Lutador KOF / Tekken',
    prompt:
      'Lutador contemporâneo de estatura alta e ombros largos, cabelo curto espetado, jaqueta de combate sem mangas ou aberta, calça tática e botas pesadas com postura firme.',
  },
];

const DEFAULT_MAPPING: CharacterMappingResult = {
  characterName: 'Agente Tapera — Noir / Arcane',
  summary:
    'Modelo base semi-realista calibrado para o pipeline UUH (The Wolf Among Us / Arcane / KOF): morfologia humana sólida, superfícies foscas pintadas à mão com linhas de nanquim e contorno Inverted Hull.',
  visualTraits: [
    'Morfologia semi-realista sólida',
    'Shading Noir + Inverted Hull',
    'Roughness fosco (0.84–0.90)',
  ],
  dossier: {
    ageBracket: 'Adulto jovem (26–34 anos)',
    statureNote: 'Estatura média-alta (~1,76 m)',
    bodyBuild: 'Atlético equilibrado com ombros definidos e postura firme',
    facialStructure: 'Traços angulosos semi-realistas, mandíbula marcada e olhar expressivo',
    hairVolume: 'Cabelo médio em blocos estilizados com mechas frontais',
    clothingLayers: ['Jaqueta estruturada de couro fosco', 'Calça tática escura', 'Botas de expedição'],
    texture2DNotes:
      'Pintar Albedo em blocos painterly no Krita/GIMP com linhas de nanquim nas dobras e clavícula; manter Roughness entre 0.80 e 0.92.',
    godotShaderNotes:
      'Usar uuh_noir_toon.gdshader (shadow_smoothness 0.14) + uuh_noir_outline.gdshader em Next Pass (outline_width 0.0028).',
  },
  phenotype: {
    gender: 0.3,
    age: 0.42,
    muscle: 0.52,
    weight: 0.42,
    height: 0.58,
    proportion: 0.5,
    faceWidth: 0.48,
    jawStrength: 0.52,
    eyeSize: 0.58,
    eyeTilt: 0.56,
    noseSize: 0.46,
    headScale: 0.52,
    hairVolume: 0.58,
    facialHairVolume: 0.0,
    coatOpenness: 0.65,
    garmentFit: 0.5,
    ethnicity: 'mixed',
    skinColor: '#D6A488',
    hairColor: '#2B2220',
    eyeColor: '#38BDF8',
    topColor: '#263140',
    topSecondaryColor: '#CBD5E1',
    bottomColor: '#1B2028',
    shoesColor: '#14171D',
    accentColor: '#D97706',
  },
  visual3DHints: {
    hairStyle: 'bob',
    topStyle: 'jacket',
    topPattern: 'solid',
    bottomStyle: 'tactical',
    shoesStyle: 'boots',
    hatStyle: 'none',
    neckAccessory: 'none',
    hasGlasses: false,
    facialHair: 'none',
    hasHorns: false,
    hasWings: false,
    hasTail: false,
    equipmentType: 'none',
    pose: 'relaxed',
  },
  matchedAssets: [],
  mpfbTargets: [],
  blenderSteps: [
    'Camada 1 (MPFB2): Ajuste os sliders de morfologia e selecione os assets listados mantendo proporções humanas sólidas.',
    'Camada 2 (Blender): Higienize a malha, organize as UVs e exporte o arquivo .glb limpo para a Godot.',
    'Camada 3 (Krita/GIMP): Pinte o Albedo com blocos de cor e linhas de nanquim nos vincos, mantendo Roughness alto (0.75–0.95).',
    'Camada 4 (Godot Engine): Aplique uuh_noir_toon.gdshader e uuh_noir_outline.gdshader no Next Pass.',
  ],
};

const CONFIDENCE_TEXT: Record<'exact' | 'close' | 'adapted', { label: string; color: string }> = {
  exact: { label: 'Correspondência Direta', color: 'text-emerald-400' },
  close: { label: 'Aproximação Próxima', color: 'text-sky-400' },
  adapted: { label: 'Asset Adaptado (Material/Escala)', color: 'text-amber-400' },
};

function compressImageFile(file: File, maxDim = 896): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('mapper');
  const [catalogStatus, setCatalogStatus] = useState<CatalogSummaryResponse | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [description, setDescription] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [mappingLoading, setMappingLoading] = useState(false);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<CharacterMappingResult>(DEFAULT_MAPPING);
  const [showSliders, setShowSliders] = useState(true);
  const [sliderTab, setSliderTab] = useState<'face' | 'body' | 'style'>('face');
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const viewportRef = useRef<CharacterViewportHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadCatalogStatus = async () => {
    try {
      setStatusError(null);
      const res = await fetch('/api/makehuman/status');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Falha ao carregar status do catálogo MakeHuman.');
      }
      const data = (await res.json()) as CatalogSummaryResponse;
      setCatalogStatus(data);
    } catch (err) {
      setStatusError((err as Error).message);
    }
  };

  useEffect(() => {
    loadCatalogStatus();
  }, []);

  useEffect(() => {
    if (!catalogStatus || mapping.matchedAssets.length > 0) return;
    const slotsToSeed: { slot: string; slotLabel: string; trait: string; color: string }[] = [
      { slot: 'hair', slotLabel: 'Cabelo (Hair)', trait: 'Cabelo médio em blocos estilizados', color: '#2B2220' },
      { slot: 'eyes', slotLabel: 'Olhos (Eyes)', trait: 'Olhos expressivos semi-realistas', color: '#38BDF8' },
      { slot: 'skin', slotLabel: 'Material de Pele (Skin)', trait: 'Pele fosca para pintura 2D', color: '#D6A488' },
      { slot: 'top', slotLabel: 'Parte Superior (Top / Shirt)', trait: 'Jaqueta estruturada', color: '#263140' },
      { slot: 'bottom', slotLabel: 'Parte Inferior (Pants / Skirt)', trait: 'Calça tática escura', color: '#1B2028' },
      { slot: 'shoes', slotLabel: 'Calçados (Shoes / Boots)', trait: 'Botas de expedição', color: '#14171D' },
    ];

    Promise.all(
      slotsToSeed.map((s) =>
        fetch(`/api/makehuman/assets?slot=${s.slot}&limit=5`)
          .then((r) => r.json())
          .then((data: { items: MakeHumanAsset[] }) => ({ s, items: data.items || [] }))
          .catch(() => ({ s, items: [] as MakeHumanAsset[] }))
      )
    ).then((results) => {
      const seeded: MappedAssetMatch[] = [];
      for (const { s, items } of results) {
        if (!items.length) continue;
        seeded.push({
          slot: s.slot as MappedAssetMatch['slot'],
          slotLabel: s.slotLabel,
          requestedTrait: s.trait,
          matchConfidence: 'close',
          adaptationNotes: `Asset base real (${items[0].packSlug}). Manter Roughness alto (0.85) e pintar linhas de nanquim no Albedo para o estilo UUH.`,
          materialOverrideHex: s.color,
          asset: items[0],
          alternatives: items.slice(1, 5),
        });
      }
      if (seeded.length > 0) {
        setMapping((prev) =>
          prev.matchedAssets.length === 0 ? { ...prev, matchedAssets: seeded } : prev
        );
      }
    });
  }, [catalogStatus, mapping.matchedAssets.length]);

  const handleSyncDocs = async () => {
    setSyncing(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/makehuman/sync', { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Falha ao sincronizar documentação.');
      }
      const data = (await res.json()) as CatalogSummaryResponse;
      setCatalogStatus(data);
    } catch (err) {
      setStatusError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMappingError('Selecione um arquivo de imagem válido (PNG, JPG ou WebP).');
      return;
    }
    try {
      const compressed = await compressImageFile(file, 1024);
      setImageDataUrl(compressed);
      setImageName(file.name);
      setMappingError(null);
    } catch (err) {
      setMappingError((err as Error).message);
    }
  };

  const handleMapCharacter = async () => {
    if (!description.trim() && !imageDataUrl) {
      setMappingError('Envie uma imagem de referência ou escreva uma descrição do personagem.');
      return;
    }
    setMappingLoading(true);
    setMappingError(null);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 50_000);

    try {
      const payload = JSON.stringify({
        description: description.trim(),
        imageDataUrl: imageDataUrl || undefined,
      });

      let res: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await fetch('/api/makehuman/map-character', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: payload,
        });
        if (res.status !== 502 && res.status !== 503 && res.status !== 504) {
          break;
        }
        if (attempt === 0) {
          await new Promise((r) => window.setTimeout(r, 800));
        }
      }

      if (!res) {
        throw new Error('Sem resposta do servidor de mapeamento.');
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 502 || res.status === 504) {
          throw new Error(
            'O proxy de rede expirou ao processar a imagem (HTTP ' +
              res.status +
              '). Tente novamente ou use uma imagem menor.'
          );
        }
        throw new Error(data.error || `Erro HTTP ${res.status} ao mapear personagem.`);
      }
      setMapping(data as CharacterMappingResult);
    } catch (err) {
      const msg = (err as Error).message || '';
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMappingError('A requisição demorou mais que o esperado. Tente novamente.');
      } else if (/failed to fetch/i.test(msg)) {
        setMappingError(
          'Conexão interrompida ao consultar o servidor de mapeamento. Verifique se o servidor está ativo e tente novamente.'
        );
      } else {
        setMappingError(msg);
      }
    } finally {
      window.clearTimeout(timer);
      setMappingLoading(false);
    }
  };

  const updatePhenotypeField = <K extends keyof PhenotypeConfig>(
    key: K,
    value: PhenotypeConfig[K]
  ) => {
    setMapping((prev) => ({
      ...prev,
      phenotype: {
        ...prev.phenotype,
        [key]: value,
      },
    }));
  };

  const updateVisualHintField = <K extends keyof Visual3DHints>(
    key: K,
    value: Visual3DHints[K]
  ) => {
    setMapping((prev) => ({
      ...prev,
      visual3DHints: {
        ...prev.visual3DHints,
        [key]: value,
      },
    }));
  };

  const handleSwapAlternative = (slotIndex: number, newAssetId: string) => {
    setMapping((prev) => {
      const target = prev.matchedAssets[slotIndex];
      if (!target) return prev;
      const allOptions = [target.asset, ...target.alternatives];
      const chosen = allOptions.find((a) => a.id === newAssetId);
      if (!chosen || chosen.id === target.asset.id) return prev;

      const nextMatches = [...prev.matchedAssets];
      nextMatches[slotIndex] = {
        ...target,
        asset: chosen,
        alternatives: allOptions.filter((a) => a.id !== chosen.id),
      };
      return { ...prev, matchedAssets: nextMatches };
    });
  };

  const handleExportSheet = async (renderDataUrl: string) => {
    setExportMessage('Gerando ficha PNG com render 3D e assets...');
    try {
      await exportCharacterBlueprintSheetPng(renderDataUrl, mapping);
      setExportMessage('Ficha PNG exportada com sucesso.');
      setTimeout(() => setExportMessage(null), 2500);
    } catch {
      setExportMessage('Falha ao compor ficha PNG.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F14] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/90 bg-[#0E131A] px-6 py-3.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('mapper');
            }}
            className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 font-display"
          >
            MPFB2 Asset Studio
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                ['mapper', 'Mapeador'],
                ['catalog', 'Catálogo'],
                ['docs', 'Documentação'],
                ['skill', 'Skill & Shaders'],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  activeTab === tab
                    ? 'text-slate-100 border-amber-500'
                    : 'text-slate-400 border-transparent hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleSyncDocs}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Sincronizando...' : 'Sincronizar Docs'}
            </button>
          </div>
        </div>

        <div className="flex md:hidden items-center gap-4 mt-3 pt-3 border-t border-slate-800/70 overflow-x-auto text-xs font-medium">
          {(
            [
              ['mapper', 'Mapeador'],
              ['catalog', 'Catálogo'],
              ['docs', 'Documentação'],
              ['skill', 'Skill & Shaders'],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-2 py-1 whitespace-nowrap shrink-0 ${
                activeTab === tab ? 'text-amber-400 font-semibold' : 'text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>Fonte: static.makehumancommunity.org</span>
            <span aria-hidden="true">·</span>
            {catalogStatus ? (
              <>
                <span className="font-mono text-slate-200">{catalogStatus.totalAssets} assets</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-200">{catalogStatus.totalPacks} packs</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-200">{catalogStatus.totalDocs} docs MPFB2</span>
                <span aria-hidden="true">·</span>
                <span>Estilo: Semi-Realista Graphic Novel / Noir</span>
              </>
            ) : (
              <span>Conectando ao índice oficial MakeHuman & MPFB2...</span>
            )}
          </div>
          {exportMessage && <span className="text-amber-400 font-medium">{exportMessage}</span>}
        </div>

        {statusError && (
          <div className="p-3.5 rounded-lg border border-red-900/60 bg-red-950/30 text-xs text-red-300">
            {statusError}
          </div>
        )}

        {activeTab === 'mapper' && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <section className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#121821] p-5 flex flex-col justify-between gap-5">
                <div className="space-y-5">
                  <div>
                    <h1 className="text-xl font-bold text-slate-100 tracking-tight">
                      Mapeamento de Personagem
                    </h1>
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      Traduza referências visuais ou texto para o acervo real do MakeHuman/MPFB2, visualize em estilo Graphic Novel / Noir e exporte em <span className="font-mono text-slate-300">.glb</span> para Blender e Godot.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Imagem de Referência (Opcional)
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileChange}
                      className="hidden"
                    />

                    {imageDataUrl ? (
                      <div className="relative rounded-lg border border-slate-700 bg-[#0B0F14] p-2 flex items-center gap-3">
                        <img
                          src={imageDataUrl}
                          alt="Referência do personagem"
                          className="w-16 h-16 rounded object-cover shrink-0 border border-slate-800"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-slate-200 truncate">
                            {imageName || 'imagem_referencia'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Otimizada para análise multimodal
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setImageDataUrl(null);
                            setImageName('');
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          title="Remover imagem"
                          className="p-2 rounded-md text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full py-5 px-4 rounded-lg border border-dashed border-slate-700 hover:border-amber-500/60 bg-[#0D1117] text-center transition-colors flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ImagePlus className="w-5 h-5 text-slate-400" />
                        <span className="text-xs font-medium text-slate-300">
                          Selecionar imagem PNG, JPG ou WebP
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="char-description"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Descrição Textual do Personagem
                    </label>
                    <textarea
                      id="char-description"
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Ex.: Investigador noir no estilo The Wolf Among Us, sobretudo escuro, barba curta, fedora..."
                      className="w-full rounded-lg bg-[#0D1117] border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-y"
                    />

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {EXAMPLE_PROMPTS.map((ex) => (
                        <button
                          key={ex.label}
                          type="button"
                          onClick={() => setDescription(ex.prompt)}
                          className="px-2.5 py-1 text-xs rounded-md bg-[#0D1117] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                        >
                          {ex.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {mappingError && (
                    <div className="p-3 rounded-lg border border-red-900/60 bg-red-950/30 text-xs text-red-300">
                      {mappingError}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleMapCharacter}
                    disabled={mappingLoading}
                    className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    <Wand2 className={`w-4 h-4 ${mappingLoading ? 'animate-spin' : ''}`} />
                    {mappingLoading
                      ? 'Mapeando e Adaptando Assets...'
                      : 'Mapear Personagem no MakeHuman'}
                  </button>
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowSliders((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                      Ajuste Fino do Modelo 3D (Corpo, Rosto e Estilo)
                    </span>
                    <span className="font-mono text-slate-500">
                      {showSliders ? 'Ocultar' : 'Editar'}
                    </span>
                  </button>

                  {showSliders && (
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#0D1117] p-1 border border-slate-800 text-xs">
                        {(
                          [
                            ['face', 'Rosto & Barba'],
                            ['body', 'Corpo'],
                            ['style', 'Roupas & Estilo'],
                          ] as const
                        ).map(([tabKey, tabLabel]) => (
                          <button
                            key={tabKey}
                            type="button"
                            onClick={() => setSliderTab(tabKey)}
                            className={`py-1 rounded font-medium transition-colors cursor-pointer ${
                              sliderTab === tabKey
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {tabLabel}
                          </button>
                        ))}
                      </div>

                      {sliderTab === 'face' && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2 text-xs pb-2 border-b border-slate-800/70">
                            <label className="space-y-1">
                              <span className="text-slate-400 block">Barba / Bigode</span>
                              <select
                                value={mapping.visual3DHints.facialHair}
                                onChange={(e) => {
                                  const nextFH = e.target.value as Visual3DHints['facialHair'];
                                  setMapping((prev) => ({
                                    ...prev,
                                    visual3DHints: { ...prev.visual3DHints, facialHair: nextFH },
                                    phenotype: {
                                      ...prev.phenotype,
                                      facialHairVolume:
                                        nextFH === 'none'
                                          ? 0
                                          : prev.phenotype.facialHairVolume > 0.05
                                            ? prev.phenotype.facialHairVolume
                                            : nextFH === 'stubble'
                                              ? 0.32
                                              : 0.56,
                                    },
                                  }));
                                }}
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="none">Sem Barba (Liso)</option>
                                <option value="stubble">Barba Por Fazer</option>
                                <option value="mustache">Apenas Bigode</option>
                                <option value="goatee">Cavanhaque</option>
                                <option value="beard">Barba Cheia</option>
                              </select>
                            </label>

                            <div className="space-y-1">
                              <div className="flex justify-between">
                                <span className="text-slate-400">Volume da Barba</span>
                                <span className="font-mono text-slate-200">
                                  {(mapping.phenotype.facialHairVolume ?? 0).toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.1}
                                max={1}
                                step={0.02}
                                disabled={mapping.visual3DHints.facialHair === 'none'}
                                value={mapping.phenotype.facialHairVolume ?? 0.5}
                                onChange={(e) =>
                                  updatePhenotypeField('facialHairVolume', parseFloat(e.target.value))
                                }
                                className="w-full accent-amber-500 cursor-pointer disabled:opacity-40"
                              />
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            {(
                              [
                                ['headScale', 'Proporção Cabeça (Realista ↔ Cartoon)'],
                                ['faceWidth', 'Largura Facial'],
                                ['jawStrength', 'Força do Maxilar / Queixo'],
                                ['eyeSize', 'Tamanho dos Olhos'],
                                ['eyeTilt', 'Inclinação dos Olhos'],
                                ['noseSize', 'Projeção do Nariz'],
                                ['hairVolume', 'Volume do Cabelo'],
                              ] as const
                            ).map(([field, label]) => (
                              <div key={field} className="space-y-1">
                                <div className="flex justify-between text-xs">
                                  <span className="text-slate-400">{label}</span>
                                  <span className="font-mono text-slate-200">
                                    {(mapping.phenotype[field] ?? 0.5).toFixed(2)}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={1}
                                  step={0.02}
                                  value={mapping.phenotype[field] ?? 0.5}
                                  onChange={(e) =>
                                    updatePhenotypeField(field, parseFloat(e.target.value))
                                  }
                                  className="w-full accent-amber-500 cursor-pointer"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {sliderTab === 'body' && (
                        <div className="space-y-2.5">
                          {(
                            [
                              ['gender', 'Gênero (Fem ↔ Masc)'],
                              ['age', 'Idade (Jovem ↔ Sênior)'],
                              ['muscle', 'Massa Muscular'],
                              ['weight', 'Peso Corporal'],
                              ['height', 'Altura'],
                            ] as const
                          ).map(([field, label]) => (
                            <div key={field} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-slate-400">{label}</span>
                                <span className="font-mono text-slate-200">
                                  {mapping.phenotype[field].toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.02}
                                value={mapping.phenotype[field]}
                                onChange={(e) =>
                                  updatePhenotypeField(field, parseFloat(e.target.value))
                                }
                                className="w-full accent-amber-500 cursor-pointer"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      {sliderTab === 'style' && (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <label className="space-y-1">
                              <span className="text-slate-400 block">Peça Superior (Camada Ext.)</span>
                              <select
                                value={mapping.visual3DHints.topStyle}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'topStyle',
                                    e.target.value as Visual3DHints['topStyle']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="coat">Sobretudo (Trench)</option>
                                <option value="jacket">Jaqueta</option>
                                <option value="suit">Terno / Blazer</option>
                                <option value="hoodie">Moletom / Capuz</option>
                                <option value="shirt">Camisa Social</option>
                                <option value="tshirt">Camiseta</option>
                                <option value="tank">Regata</option>
                                <option value="armor">Armadura</option>
                                <option value="dress">Vestido</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Peça Inferior</span>
                              <select
                                value={mapping.visual3DHints.bottomStyle}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'bottomStyle',
                                    e.target.value as Visual3DHints['bottomStyle']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="pants">Calça</option>
                                <option value="tactical">Calça Tática / Cargo</option>
                                <option value="shorts">Shorts / Bermuda</option>
                                <option value="skirt">Saia</option>
                                <option value="dress_long">Saia / Vestido Longo</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Calçado</span>
                              <select
                                value={mapping.visual3DHints.shoesStyle}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'shoesStyle',
                                    e.target.value as Visual3DHints['shoesStyle']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="boots">Botas</option>
                                <option value="sneakers">Tênis</option>
                                <option value="dress_shoes">Sapato Social</option>
                                <option value="sandals">Sandálias</option>
                                <option value="barefoot">Descalço</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Cabelo / Penteado</span>
                              <select
                                value={mapping.visual3DHints.hairStyle}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'hairStyle',
                                    e.target.value as Visual3DHints['hairStyle']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <optgroup label="Clássicos">
                                  <option value="short">Curto</option>
                                  <option value="bob">Médio / Bob</option>
                                  <option value="long">Longo</option>
                                  <option value="ponytail">Rabo de Cavalo</option>
                                  <option value="spiky">Espetado</option>
                                  <option value="braided">Trançado</option>
                                  <option value="afro">Volumoso / Afro</option>
                                  <option value="bald">Careca</option>
                                </optgroup>
                                <optgroup label="Concept Art (Noir / Luta / Anime)">
                                  <option value="wolf_slick">Noir Repuxado (Wolf Among Us)</option>
                                  <option value="undercut_noir">Undercut Moderno (Arcane / Noir)</option>
                                  <option value="kof_flame">Franja Assimétrica (KOF)</option>
                                  <option value="kof_mai">Rabo Alto c/ Mechas (KOF)</option>
                                  <option value="tekken_jin">Espetado Frontal (Tekken)</option>
                                  <option value="tekken_mohawk">Topete / Moicano Alto (Tekken)</option>
                                  <option value="seiya_mane">Juba em Camadas (Cavaleiros)</option>
                                  <option value="seiya_flowing">Longo Épico Fluido (Cavaleiros)</option>
                                </optgroup>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Chapéu / Cabeça</span>
                              <select
                                value={mapping.visual3DHints.hatStyle}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'hatStyle',
                                    e.target.value as Visual3DHints['hatStyle']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="none">Nenhum</option>
                                <option value="fedora">Fedora Noir</option>
                                <option value="cap">Boné</option>
                                <option value="helmet">Capacete</option>
                                <option value="crown">Coroa</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Pescoço / Detalhe</span>
                              <select
                                value={mapping.visual3DHints.neckAccessory || 'none'}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'neckAccessory',
                                    e.target.value as Visual3DHints['neckAccessory']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="none">Nenhum</option>
                                <option value="scarf">Cachecol</option>
                                <option value="tie">Gravata</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Equipamento</span>
                              <select
                                value={mapping.visual3DHints.equipmentType}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'equipmentType',
                                    e.target.value as Visual3DHints['equipmentType']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="none">Nenhum</option>
                                <option value="bag">Mochila</option>
                                <option value="sword">Espada</option>
                                <option value="staff">Cajado</option>
                                <option value="bow">Arco</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Pose</span>
                              <select
                                value={mapping.visual3DHints.pose}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'pose',
                                    e.target.value as Visual3DHints['pose']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="relaxed">Relaxada</option>
                                <option value="a_pose">A-Pose (Rig)</option>
                                <option value="action">Ação</option>
                                <option value="sitting">Sentado</option>
                              </select>
                            </label>

                            <label className="space-y-1">
                              <span className="text-slate-400 block">Padrão 2D</span>
                              <select
                                value={mapping.visual3DHints.topPattern || 'solid'}
                                onChange={(e) =>
                                  updateVisualHintField(
                                    'topPattern',
                                    e.target.value as Visual3DHints['topPattern']
                                  )
                                }
                                className="w-full rounded bg-[#0D1117] border border-slate-700 px-2 py-1.5 text-slate-200 focus:outline-none focus:border-amber-500"
                              >
                                <option value="solid">Sólido Pintado</option>
                                <option value="paneled">Painéis Bicolor</option>
                                <option value="gradient">Degradê</option>
                                <option value="striped">Listrado</option>
                              </select>
                            </label>

                            <label className="flex items-center gap-2 pt-4 text-xs text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={mapping.visual3DHints.hasGlasses}
                                onChange={(e) =>
                                  updateVisualHintField('hasGlasses', e.target.checked)
                                }
                                className="accent-amber-500 rounded cursor-pointer"
                              />
                              <span>Usar Óculos</span>
                            </label>
                          </div>

                          <div className="space-y-2 pt-1 border-t border-slate-800/70">
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-slate-400">
                                  Abertura da Peça (Fechado ↔ Aberto)
                                </span>
                                <span className="font-mono text-slate-200">
                                  {(mapping.phenotype.coatOpenness ?? 0.65).toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.02}
                                value={mapping.phenotype.coatOpenness ?? 0.65}
                                onChange={(e) =>
                                  updatePhenotypeField('coatOpenness', parseFloat(e.target.value))
                                }
                                className="w-full accent-amber-500 cursor-pointer"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-slate-400">
                                  Caimento / Volume da Roupa (Justo ↔ Largo)
                                </span>
                                <span className="font-mono text-slate-200">
                                  {(mapping.phenotype.garmentFit ?? 0.5).toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.02}
                                value={mapping.phenotype.garmentFit ?? 0.5}
                                onChange={(e) =>
                                  updatePhenotypeField('garmentFit', parseFloat(e.target.value))
                                }
                                className="w-full accent-amber-500 cursor-pointer"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-1.5 pt-1">
                            {(
                              [
                                ['skinColor', 'Pele'],
                                ['hairColor', 'Cabelo'],
                                ['eyeColor', 'Olhos'],
                                ['topColor', 'Externa'],
                                ['topSecondaryColor', 'Camisa'],
                                ['bottomColor', 'Inferior'],
                                ['shoesColor', 'Calçado'],
                                ['accentColor', 'Detalhe'],
                              ] as const
                            ).map(([colorKey, label]) => (
                              <label
                                key={colorKey}
                                className="flex items-center gap-1.5 text-[11px] text-slate-400 bg-[#0D1117] border border-slate-800 rounded px-1.5 py-1 cursor-pointer"
                              >
                                <input
                                  type="color"
                                  value={mapping.phenotype[colorKey] || '#334155'}
                                  onChange={(e) => updatePhenotypeField(colorKey, e.target.value)}
                                  className="w-3.5 h-3.5 bg-transparent border-0 p-0 cursor-pointer shrink-0"
                                />
                                <span className="truncate">{label}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section className="lg:col-span-8 flex flex-col">
                <CharacterViewport
                  ref={viewportRef}
                  phenotype={mapping.phenotype}
                  hints={mapping.visual3DHints}
                  characterName={mapping.characterName}
                  onExportSheet={handleExportSheet}
                />
              </section>
            </div>

            {/* UUH Structured Dossier */}
            {mapping.dossier && (
              <section className="p-5 rounded-xl border border-slate-800 bg-[#121821] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <h2 className="text-base font-semibold text-slate-100">
                    Dossiê Técnico UUH (Tradução Visual → Texto Estruturado)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('skill')}
                    className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                  >
                    Exportar Dossiê + Shaders Godot →
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500 font-medium">Faixa Etária & Estatura</div>
                    <div className="text-slate-200 mt-1">
                      {mapping.dossier.ageBracket} · {mapping.dossier.statureNote}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-medium">Biotipo & Massa</div>
                    <div className="text-slate-200 mt-1">{mapping.dossier.bodyBuild}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-medium">Estrutura Facial & Cabelo</div>
                    <div className="text-slate-200 mt-1">
                      {mapping.dossier.facialStructure} · {mapping.dossier.hairVolume}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-medium">Camadas de Roupa</div>
                    <div className="text-slate-200 mt-1">
                      {mapping.dossier.clothingLayers.join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800/70 text-xs">
                  <div className="text-slate-300">
                    <span className="text-slate-400 font-medium">Pintura 2D (Krita/GIMP): </span>
                    {mapping.dossier.texture2DNotes}
                  </div>
                  <div className="text-slate-300">
                    <span className="text-slate-400 font-medium">Shading Godot Engine: </span>
                    {mapping.dossier.godotShaderNotes}
                  </div>
                </div>
              </section>
            )}

            {/* Matched Official MakeHuman Assets List */}
            <section className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-100">
                    Assets Oficiais Adaptados — {mapping.characterName}
                  </h2>
                  <p className="text-sm text-slate-400 mt-1 max-w-4xl">{mapping.summary}</p>
                </div>

                {mapping.visualTraits.length > 0 && (
                  <div className="text-xs text-slate-400">
                    {mapping.visualTraits.slice(0, 4).join(' · ')}
                  </div>
                )}
              </div>

              {mapping.matchedAssets.length === 0 ? (
                <div className="p-8 rounded-xl border border-slate-800 bg-[#121821] text-center text-sm text-slate-400">
                  Carregando assets reais do catálogo oficial MakeHuman...
                </div>
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  {mapping.matchedAssets.map((match, idx) => {
                    const conf = CONFIDENCE_TEXT[match.matchConfidence] || CONFIDENCE_TEXT.adapted;
                    const allOptions = [match.asset, ...match.alternatives];
                    return (
                      <article
                        key={`${match.slot}-${idx}`}
                        className="p-4 rounded-xl border border-slate-800 bg-[#121821] flex flex-col gap-3.5"
                      >
                        <div className="flex items-start gap-4">
                          <AssetThumb
                            thumbnailFile={match.asset.thumbnailFile}
                            alt={match.asset.name}
                            accentHex={match.materialOverrideHex}
                            sizeClass="w-16 h-16"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-300">{match.slotLabel}</span>
                              <span className={`font-medium ${conf.color}`}>{conf.label}</span>
                            </div>

                            <h3 className="text-base font-semibold text-slate-100 truncate mt-0.5">
                              {match.asset.name}
                            </h3>

                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-1">
                              <span className="font-mono text-amber-400">{match.asset.code}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">pack: {match.asset.packSlug}</span>
                              <span aria-hidden="true">·</span>
                              <span>{match.asset.assetType}</span>
                              <span aria-hidden="true">·</span>
                              <span>{match.asset.author}</span>
                              <span aria-hidden="true">·</span>
                              <span>{match.asset.license}</span>
                            </div>
                          </div>
                        </div>

                        <div className="text-xs text-slate-300 bg-[#0D1117] border border-slate-800/80 rounded-lg px-3 py-2.5 leading-relaxed">
                          <span className="text-slate-400 font-medium">
                            Adaptação Blender / Textura 2D:{' '}
                          </span>
                          {match.adaptationNotes}
                          {match.materialOverrideHex && (
                            <span className="inline-flex items-center gap-1.5 ml-2 font-mono text-slate-300">
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-sm border border-slate-600"
                                style={{ backgroundColor: match.materialOverrideHex }}
                              />
                              {match.materialOverrideHex}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <a
                              href={match.asset.docUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                            >
                              Docs do Pack <ExternalLink className="w-3 h-3" />
                            </a>
                            {match.asset.sourceUrl && match.asset.sourceUrl !== match.asset.docUrl && (
                              <a
                                href={match.asset.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
                              >
                                Repositório (
                                {match.asset.nodeId ? `node/${match.asset.nodeId}` : 'fonte'})
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {match.asset.zipUrl && (
                              <a
                                href={match.asset.zipUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                              >
                                Baixar Pack ZIP <Download className="w-3 h-3" />
                              </a>
                            )}
                          </div>

                          {allOptions.length > 1 && (
                            <select
                              value={match.asset.id}
                              onChange={(e) => handleSwapAlternative(idx, e.target.value)}
                              aria-label={`Trocar asset de ${match.slotLabel}`}
                              className="max-w-[210px] px-2.5 py-1 rounded bg-[#0D1117] border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                            >
                              {allOptions.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.name} ({opt.code})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                <div className="p-5 rounded-xl border border-slate-800 bg-[#121821]">
                  <h3 className="text-sm font-semibold text-slate-100 mb-3">
                    Targets & Blendshapes Recomendados
                  </h3>
                  {mapping.mpfbTargets.length > 0 ? (
                    <div className="space-y-2">
                      {mapping.mpfbTargets.map((t, i) => (
                        <div
                          key={`${t.targetName}-${i}`}
                          className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-800/70 last:border-b-0 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-slate-200 truncate">{t.targetName}</div>
                            <div className="text-slate-500">pack: {t.pack}</div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-mono text-amber-400">
                              {t.value >= 0 ? `+${t.value.toFixed(2)}` : t.value.toFixed(2)}
                            </span>
                            <a
                              href={t.docUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sky-400 hover:underline"
                            >
                              Docs
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Os targets anatômicos serão sugeridos após mapear um personagem específico.
                    </p>
                  )}
                </div>

                <div className="p-5 rounded-xl border border-slate-800 bg-[#121821]">
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Pipeline em 4 Camadas (MPFB2 → Blender → Krita → Godot)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('skill')}
                      className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                    >
                      Abrir Scripts & Shaders →
                    </button>
                  </div>
                  <ol className="space-y-2 text-xs text-slate-300 list-decimal list-inside leading-relaxed">
                    {mapping.blenderSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'catalog' && catalogStatus && (
          <CatalogBrowser
            packs={catalogStatus.packs}
            slotCounts={catalogStatus.slotCounts}
            totalAssets={catalogStatus.totalAssets}
          />
        )}

        {activeTab === 'docs' && catalogStatus && <DocsViewer packs={catalogStatus.packs} />}

        {activeTab === 'skill' && (
          <SkillExporter
            mapping={mapping}
            totalAssets={catalogStatus?.totalAssets || 0}
            totalPacks={catalogStatus?.totalPacks || 0}
          />
        )}
      </main>
    </div>
  );
}
