import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { CharacterMappingResult } from '../types/makehuman.ts';
import {
  generateGodotShaderPack,
  generateMhmPreset,
  generateMpfbBlenderScript,
  generateSkillMarkdown,
  generateUuhDossierMarkdown,
  type MpfbRigPreset,
} from '../utils/skillGenerator.ts';

interface SkillExporterProps {
  mapping: CharacterMappingResult;
  totalAssets: number;
  totalPacks: number;
}

type ExportTab = 'blender' | 'godot' | 'dossier' | 'mhm' | 'skill';

export function SkillExporter({ mapping, totalAssets, totalPacks }: SkillExporterProps) {
  const [activeTab, setActiveTab] = useState<ExportTab>('blender');
  const [rigPreset, setRigPreset] = useState<MpfbRigPreset>('game_engine');
  const [copied, setCopied] = useState(false);

  const safeSlug = mapping.characterName.toLowerCase().replace(/[^a-z0-9]+/g, '_');

  const contentMap: Record<ExportTab, { code: string; filename: string }> = {
    blender: {
      code: generateMpfbBlenderScript(mapping, rigPreset),
      filename: `${safeSlug}_mpfb2_uuh.py`,
    },
    godot: {
      code: generateGodotShaderPack(mapping),
      filename: 'uuh_noir_shaders.gdshader',
    },
    dossier: {
      code: generateUuhDossierMarkdown(mapping),
      filename: `${safeSlug}_dossie_uuh.md`,
    },
    mhm: {
      code: generateMhmPreset(mapping, rigPreset),
      filename: `${safeSlug}.mhm`,
    },
    skill: {
      code: generateSkillMarkdown(totalAssets, totalPacks),
      filename: 'SKILL.md',
    },
  };

  const { code: currentCode, filename: currentFilename } = contentMap[activeTab];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(currentCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([currentCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-100 tracking-tight">
            Pipeline UUH: Blender MPFB2, Shaders Godot & Skill
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Gere a malha contínua com esqueleto pronto para animar na Godot 4 a partir do escaneamento de{' '}
            <span className="text-slate-200 font-medium">{mapping.characterName}</span>, além dos shaders{' '}
            <span className="font-mono text-slate-200">.gdshader</span> e do dossiê de pintura 2D.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiado' : 'Copiar Código'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Baixar {currentFilename}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#10151C] border border-slate-800 w-fit">
          {(
            [
              ['blender', 'Script Blender MPFB2 (.py)'],
              ['godot', 'Shaders Godot 4 (.gdshader)'],
              ['dossier', 'Dossiê UUH (.md)'],
              ['mhm', 'Preset MakeHuman (.mhm)'],
              ['skill', 'Skill (SKILL.md)'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3.5 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === key
                  ? 'bg-slate-800 text-slate-100 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {(activeTab === 'blender' || activeTab === 'mhm') && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="mpfb-rig-select" className="text-slate-400">
              Esqueleto (Rig):
            </label>
            <select
              id="mpfb-rig-select"
              value={rigPreset}
              onChange={(e) => setRigPreset(e.target.value as MpfbRigPreset)}
              className="px-3 py-1.5 rounded-lg bg-[#10151C] border border-slate-700 text-slate-100 text-xs focus:outline-none focus:border-amber-500"
            >
              <option value="game_engine">Game Engine (Godot 4 Skeleton3D / Unity)</option>
              <option value="mixamo">Mixamo (Compatível animações Mixamo)</option>
              <option value="default">MakeHuman Default (C/ dedos e ossos faciais)</option>
            </select>
          </div>
        )}
      </div>

      {activeTab === 'blender' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-lg border border-slate-800 bg-[#10151C]">
            <div className="font-semibold text-amber-400">1. Malha Contínua + Targets</div>
            <p className="text-slate-400 mt-1">
              Cria o corpo contínuo MakeHuman no MPFB2 e aplica etnia, macrodetails e alvos faciais/corporais do escaneamento.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-800 bg-[#10151C]">
            <div className="font-semibold text-amber-400">2. Roupas + Esqueleto + Limpeza</div>
            <p className="text-slate-400 mt-1">
              Veste e reajusta roupas/cabelo com as cores foscas UUH, aplica o rig <span className="font-mono text-slate-200">{rigPreset}</span> com pesos e remove pele oculta.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-slate-800 bg-[#10151C]">
            <div className="font-semibold text-amber-400">3. .GLB Pronto para Godot 4</div>
            <p className="text-slate-400 mt-1">
              Exporta <span className="font-mono text-slate-200">{safeSlug}_uuh_rigged.glb</span> preservando Armature e Skinning para animar direto no Godot.
            </p>
          </div>
        </div>
      )}

      <pre className="p-5 rounded-xl border border-slate-800 bg-[#0D1117] text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed max-h-[640px]">
        <code>{currentCode}</code>
      </pre>
    </div>
  );
}
