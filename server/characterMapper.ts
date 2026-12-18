import { GoogleGenAI } from '@google/genai';
import type {
  AssetSlot,
  CharacterMappingResult,
  MakeHumanAsset,
  MakeHumanDocPage,
  MappedAssetMatch,
  PhenotypeConfig,
  UuhDossier,
  Visual3DHints,
} from '../src/types/makehuman.ts';
import { searchCatalogCandidates } from './makehumanCatalog.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não encontrada no servidor. Verifique Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 22_000,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

interface GenAiErrorShape {
  statusCode?: number;
  status?: number;
  message?: string;
  error?: { code?: number; message?: string };
  data$?: {
    httpMeta?: { response?: { status?: number } };
    error?: { code?: number; message?: string };
  };
  cause?: { statusCode?: number };
}

function getHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as GenAiErrorShape;
  const code =
    e.statusCode ??
    e.status ??
    e.data$?.httpMeta?.response?.status ??
    e.error?.code ??
    e.data$?.error?.code ??
    e.cause?.statusCode;
  return typeof code === 'number' && code >= 100 && code < 600 ? code : null;
}

function extractApiErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err || 'Erro desconhecido');
  const e = err as GenAiErrorShape;
  return (
    e.error?.message ||
    e.data$?.error?.message ||
    e.message ||
    'Falha na comunicação com o serviço de análise.'
  );
}

interface ProportionCalibration {
  estimatedHeadToBodyRatio: number;
  shoulderToHipRatio: number;
  waistTaper: number;
  skinToneObserved: string;
  visibleGarmentCut: string;
  facialHairObserved: string;
}

interface Stage1Analysis {
  characterName: string;
  summary: string;
  visualTraits: string[];
  proportionCalibration: ProportionCalibration;
  dossier: UuhDossier;
  phenotype: PhenotypeConfig;
  visual3DHints: Visual3DHints;
  slotQueries: {
    hair: string[];
    eyes: string[];
    eyebrows: string[];
    eyelashes: string[];
    skin: string[];
    top: string[];
    bottom: string[];
    dress_suit: string[];
    shoes: string[];
    hat: string[];
    glasses: string[];
    bodyparts: string[];
    equipment: string[];
    pose: string[];
  };
  useDressOrSuitInsteadOfSeparateTopBottom: boolean;
  needsHat: boolean;
  needsGlasses: boolean;
  needsBodyparts: boolean;
  needsEquipment: boolean;
}

const SLOT_LABELS: Record<string, string> = {
  hair: 'Cabelo (Hair)',
  eyes: 'Olhos (Eyes)',
  eyebrows: 'Sobrancelhas (Eyebrows)',
  eyelashes: 'Cílios (Eyelashes)',
  skin: 'Material de Pele (Skin)',
  top: 'Parte Superior (Top / Shirt)',
  bottom: 'Parte Inferior (Pants / Skirt)',
  dress_suit: 'Traje / Vestido Completo (Suit / Dress)',
  shoes: 'Calçados (Shoes / Boots)',
  hat: 'Chapéu / Capacete / Máscara (Hat / Mask)',
  glasses: 'Óculos / Visor (Glasses)',
  bodyparts: 'Partes Extras (Barba / Chifres / Asas)',
  equipment: 'Equipamento / Luvas / Arma',
  pose: 'Pose (Pose)',
};

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) return null;
  return { mimeType, data: match[2] };
}

export async function mapCharacterToMakeHuman(params: {
  description?: string;
  imageDataUrl?: string;
  assets: MakeHumanAsset[];
  docs: MakeHumanDocPage[];
}): Promise<CharacterMappingResult> {
  const ai = getAiClient();
  const { description = '', imageDataUrl, assets } = params;

  const trimmedDesc = description.trim();
  const parsedImg = imageDataUrl ? parseDataUrl(imageDataUrl) : null;

  if (!trimmedDesc && !parsedImg) {
    const err = new Error(
      imageDataUrl
        ? 'Formato de imagem não suportado. Use JPEG, PNG, WEBP ou GIF.'
        : 'Envie uma imagem de referência ou uma descrição textual do personagem.'
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  // Stage 1: Fast visual/textual UUH Dossier + MakeHuman phenotype extraction using gemini-3.5-flash-lite
  const stage1Input: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (parsedImg) {
    stage1Input.push({
      type: 'image',
      mime_type: parsedImg.mimeType,
      data: parsedImg.data,
    });
  }

  stage1Input.push({
    type: 'text',
    text: `Analise cuidadosamente este personagem${parsedImg ? ' a partir da IMAGEM DE REFERÊNCIA enviada' : ''}${trimmedDesc ? ` (Descrição do usuário: "${trimmedDesc}")` : ''} seguindo o pipeline 3D Estilizado / Graphic Novel (The Wolf Among Us, Arcane, KOF/Tekken) para MakeHuman / MPFB2 -> Blender -> Godot.
Responda em Português (PT-BR) para characterName, summary, visualTraits, proportionCalibration.visibleGarmentCut, proportionCalibration.facialHairObserved e dossier.

REGRA PARA CHARACTER SHEETS / TURNAROUNDS (múltiplas vistas na mesma imagem, ex: FRONT / SIDE / BACK / DETAILS):
- Se a imagem mostrar o MESMO personagem em múltiplas vistas ou poses lado a lado, trate-o como UM ÚNICO personagem:
  * Use a vista FRONT (neutra) para medir estimatedHeadToBodyRatio, shoulderToHipRatio, waistTaper e corte frontal da roupa (e prefira pose="a_pose" ou "relaxed" se houver vista neutra frontal, mesmo que haja outra pose de ação ao lado).
  * Use a vista SIDE para calibrar perfil do nariz (noseSize), mandíbula/queixo (jawStrength) e projeção do busto/peitoral.
  * Use a vista BACK para confirmar comprimento/nuca do cabelo e recorte traseiro da roupa (ex: top nadador/tank, shorts, sobretudo).
  * Use os quadros de DETAILS / close-up de rosto para extrair com alta precisão eyeColor, eyeSize, eyeTilt, sobrancelhas, brincos/piercings, colares, luvas/ataduras e paleta exata.

PROTOCOLO DE CALIBRAÇÃO ANATÔMICA E PROPORÇÕES (execute nesta ordem):
1. MEDIÇÕES VISUAIS (proportionCalibration):
   - estimatedHeadToBodyRatio: conte quantas cabeças cabem na altura total de uma figura em pé (ex: 7.5–8.0 adulto realista/semi-realista, 6.8 jovem, 5.0–5.5 cartoon; para retrato de busto, estime pelo porte adulto ~7.6).
   - shoulderToHipRatio: largura dos ombros dividida pela largura do quadril (0.85 estreito/feminino .. 1.0 equilibrado .. 1.35 ombros largos/atlético).
   - waistTaper: estreitamento da cintura (0.1 reto/robusto .. 0.5 natural .. 0.9 cintura marcada / ampulheta / V-taper).
   - skinToneObserved: descreva o tom de PELE NATURAL amostrado EXCLUSIVAMENTE no rosto, pescoço ou mãos expostas (ignorando completamente a cor das roupas, sombra ou iluminação colorida).
   - visibleGarmentCut: descreva separadamente a camada externa (ex: sobretudo até abaixo do joelho, jaqueta aberta na cintura, moletom, top esportivo) e a camada interna (camisa, camiseta, gravata, cachecol, shorts, calça, pés descalços/botas).
   - facialHairObserved: descreva se há barba/bigode REALMENTE visíveis. ATENÇÃO: NÃO confunda sombra do lábio/nariz ou traço de sombra com bigode/barba. Se o rosto estiver limpo, escreva "nenhum (rosto limpo)".

2. CONVERSÃO PARA SLIDERS DO MODELO 3D (0.0 a 1.0, 0.5 = neutro):
   - gender: 0.05–0.28 silhueta feminina (seios visíveis e cintura definida), 0.50 andrógino, 0.72–0.94 silhueta masculina (peitoral e ombros largos).
   - age: 0.15 adolescente, 0.35 jovem adulto, 0.55 adulto, 0.80 idoso.
   - muscle & weight: diferencie definição muscular atlética (muscle 0.65–0.95, weight 0.25–0.45) de volume/gordura corporal (weight alto) ou corpo esguio (ambos ~0.25).
   - height: 0.25 baixo (~1.55m), 0.50 médio (~1.75m), 0.85 alto (~1.92m).
   - headScale: derive diretamente de estimatedHeadToBodyRatio com proporções orgânicas realistas (7.8–8.0 -> 0.36; 7.5 -> 0.44; 6.8 -> 0.54; <=5.5 -> 0.68). Evite cabeças exageradas/caricatas!
   - faceWidth (0.25 estreito .. 0.80 largo), jawStrength (0.25 suave .. 0.85 quadrado), eyeSize (0.30 estreitos .. 0.48 semi-realista natural .. 0.62 expressivos — NUNCA anime exagerado), eyeTilt (0.25 caídos .. 0.50 retos .. 0.78 inclinados), noseSize (0.28 delicado .. 0.80 marcante), hairVolume (0.20 rente .. 0.58 natural .. 0.92 volumoso).

3. ISOLAÇÃO PELE vs. ROUPAS (REGRA CRÍTICA):
   - A pele do corpo todo deve ser UMA COR ÚNICA NATURAL e uniforme (phenotype.skinColor), amostrada apenas da pele exposta do rosto/mãos (sem manchas, sem sombras azuis/cinzas e NUNCA usando a cor da jaqueta, calça, camisa ou armadura).
   - As roupas são camadas separadas: extraia cores fiéis e independentes para topColor (peça externa), topSecondaryColor (camisa interna), bottomColor (calça/saia/shorts), shoesColor (calçado) e accentColor (cinto/cachecol/gravata/fivela/mechas).

4. PELOS FACIAIS (REGRA ESTRITA):
   - Use facialHair="none" e facialHairVolume=0.0 por padrão sempre que o rosto estiver limpo ou sem pelos faciais claramente visíveis.
   - Só use "stubble", "mustache", "goatee" ou "beard" quando houver pelos faciais evidentes, ajustando facialHairVolume (0.25 curto/ralo .. 0.90 cheio/espesso).

5. ROUPAS, PENTEADOS CONCEPT ART E ACESSÓRIOS:
   - Diferencie topStyle: "coat" (sobretudo/casaco longo abaixo do quadril/joelhos), "jacket" (jaqueta até o quadril), "suit" (terno/blazer), "hoodie" (moletom com capuz), "shirt" (camisa social), "tshirt" (camiseta), "tank" (regata/top esportivo), "armor" (armadura), "dress" (vestido).
   - Diferencie bottomStyle: "pants" (calça comprida), "tactical" (calça tática/cargo), "shorts" (shorts/bermuda), "skirt" (saia), "dress_long" (vestido longo).
   - Diferencie shoesStyle: "sneakers", "boots", "dress_shoes", "sandals", "barefoot" (descalço, quando os pés estiverem nus).
   - Penteados (hairStyle): além de "short", "bob", "long", "ponytail", "afro", "spiky", "braided", "bald", use os estilos concept-art quando combinarem: "wolf_slick" (noir repuxado p/ trás estilo Bigby/Wolf Among Us), "kof_flame" (franja assimétrica repicada estilo Kyo/Iori KOF), "tekken_jin" (pontas frontais agressivas estilo Jin/Kazuya Tekken), "seiya_mane" (juba em camadas espetadas estilo Seiya/Ikki Cavaleiros do Zodíaco), "seiya_flowing" (longo épico fluido estilo Shiryu/Saga Cavaleiros do Zodíaco), "tekken_mohawk" (moicano/topete alto com laterais baixas estilo Tekken), "kof_mai" (rabo alto com mechas frontais estilo Mai KOF), "undercut_noir" (undercut moderno volumoso / lateral raspada com franja lateral).
   - coatOpenness: 0.0 fechado/abotoamento total .. 0.75 aberto mostrando camisa interna.
   - garmentFit: 0.25 justo/slim .. 0.50 regular .. 0.85 largo/pesado.
   - neckAccessory: "scarf" (cachecol), "tie" (gravata) ou "none".
   - Equipamento: use equipmentType="none" e needsEquipment=false por padrão. Só use "bag", "sword", "staff", "bow", "shield" ou "tool" se estiver EXPLICITAMENTE visível ou descrito.
   - slotQueries: forneça 5-8 tokens em INGLÊS compatíveis com MakeHuman (ex: "trench", "coat", "overcoat", "jacket", "shirt", "tank", "shorts", "trousers", "jeans", "boots", "barefoot", "fedora", "scarf", "beard", "bob", "ponytail").`,
  });

  const stage1Schema = {
    type: 'object',
    properties: {
      characterName: { type: 'string' },
      summary: { type: 'string' },
      visualTraits: { type: 'array', items: { type: 'string' } },
      proportionCalibration: {
        type: 'object',
        properties: {
          estimatedHeadToBodyRatio: { type: 'number' },
          shoulderToHipRatio: { type: 'number' },
          waistTaper: { type: 'number' },
          skinToneObserved: { type: 'string' },
          visibleGarmentCut: { type: 'string' },
          facialHairObserved: { type: 'string' },
        },
        required: [
          'estimatedHeadToBodyRatio',
          'shoulderToHipRatio',
          'waistTaper',
          'skinToneObserved',
          'visibleGarmentCut',
          'facialHairObserved',
        ],
      },
      dossier: {
        type: 'object',
        properties: {
          ageBracket: { type: 'string' },
          statureNote: { type: 'string' },
          bodyBuild: { type: 'string' },
          facialStructure: { type: 'string' },
          hairVolume: { type: 'string' },
          clothingLayers: { type: 'array', items: { type: 'string' } },
          texture2DNotes: { type: 'string' },
          godotShaderNotes: { type: 'string' },
        },
        required: [
          'ageBracket',
          'statureNote',
          'bodyBuild',
          'facialStructure',
          'hairVolume',
          'clothingLayers',
          'texture2DNotes',
          'godotShaderNotes',
        ],
      },
      phenotype: {
        type: 'object',
        properties: {
          gender: { type: 'number' },
          age: { type: 'number' },
          muscle: { type: 'number' },
          weight: { type: 'number' },
          height: { type: 'number' },
          proportion: { type: 'number' },
          faceWidth: { type: 'number' },
          jawStrength: { type: 'number' },
          eyeSize: { type: 'number' },
          eyeTilt: { type: 'number' },
          noseSize: { type: 'number' },
          headScale: { type: 'number' },
          hairVolume: { type: 'number' },
          facialHairVolume: { type: 'number' },
          coatOpenness: { type: 'number' },
          garmentFit: { type: 'number' },
          ethnicity: { type: 'string', enum: ['caucasian', 'african', 'asian', 'mixed'] },
          skinColor: { type: 'string' },
          hairColor: { type: 'string' },
          eyeColor: { type: 'string' },
          topColor: { type: 'string' },
          topSecondaryColor: { type: 'string' },
          bottomColor: { type: 'string' },
          shoesColor: { type: 'string' },
          accentColor: { type: 'string' },
        },
        required: [
          'gender',
          'age',
          'muscle',
          'weight',
          'height',
          'proportion',
          'faceWidth',
          'jawStrength',
          'eyeSize',
          'eyeTilt',
          'noseSize',
          'headScale',
          'hairVolume',
          'facialHairVolume',
          'coatOpenness',
          'garmentFit',
          'ethnicity',
          'skinColor',
          'hairColor',
          'eyeColor',
          'topColor',
          'topSecondaryColor',
          'bottomColor',
          'shoesColor',
          'accentColor',
        ],
      },
      visual3DHints: {
        type: 'object',
        properties: {
          hairStyle: {
            type: 'string',
            enum: [
              'short',
              'bob',
              'long',
              'ponytail',
              'afro',
              'spiky',
              'bald',
              'braided',
              'wolf_slick',
              'kof_flame',
              'tekken_jin',
              'seiya_mane',
              'seiya_flowing',
              'tekken_mohawk',
              'kof_mai',
              'undercut_noir',
            ],
          },
          topStyle: {
            type: 'string',
            enum: ['tshirt', 'shirt', 'jacket', 'coat', 'hoodie', 'armor', 'dress', 'suit', 'tank'],
          },
          topPattern: {
            type: 'string',
            enum: ['solid', 'gradient', 'striped', 'paneled'],
          },
          bottomStyle: {
            type: 'string',
            enum: ['pants', 'shorts', 'skirt', 'dress_long', 'tactical'],
          },
          shoesStyle: {
            type: 'string',
            enum: ['sneakers', 'boots', 'dress_shoes', 'sandals', 'barefoot'],
          },
          hatStyle: {
            type: 'string',
            enum: ['none', 'cap', 'fedora', 'helmet', 'hood', 'crown'],
          },
          neckAccessory: {
            type: 'string',
            enum: ['none', 'scarf', 'tie'],
          },
          hasGlasses: { type: 'boolean' },
          facialHair: { type: 'string', enum: ['none', 'stubble', 'mustache', 'goatee', 'beard'] },
          hasHorns: { type: 'boolean' },
          hasWings: { type: 'boolean' },
          hasTail: { type: 'boolean' },
          equipmentType: {
            type: 'string',
            enum: ['none', 'sword', 'staff', 'bow', 'bag', 'shield', 'tool'],
          },
          pose: { type: 'string', enum: ['a_pose', 'relaxed', 'action', 'sitting'] },
        },
        required: [
          'hairStyle',
          'topStyle',
          'topPattern',
          'bottomStyle',
          'shoesStyle',
          'hatStyle',
          'neckAccessory',
          'hasGlasses',
          'facialHair',
          'hasHorns',
          'hasWings',
          'hasTail',
          'equipmentType',
          'pose',
        ],
      },
      slotQueries: {
        type: 'object',
        properties: {
          hair: { type: 'array', items: { type: 'string' } },
          eyes: { type: 'array', items: { type: 'string' } },
          eyebrows: { type: 'array', items: { type: 'string' } },
          eyelashes: { type: 'array', items: { type: 'string' } },
          skin: { type: 'array', items: { type: 'string' } },
          top: { type: 'array', items: { type: 'string' } },
          bottom: { type: 'array', items: { type: 'string' } },
          dress_suit: { type: 'array', items: { type: 'string' } },
          shoes: { type: 'array', items: { type: 'string' } },
          hat: { type: 'array', items: { type: 'string' } },
          glasses: { type: 'array', items: { type: 'string' } },
          bodyparts: { type: 'array', items: { type: 'string' } },
          equipment: { type: 'array', items: { type: 'string' } },
          pose: { type: 'array', items: { type: 'string' } },
        },
        required: ['hair', 'eyes', 'eyebrows', 'skin', 'top', 'bottom', 'shoes'],
      },
      useDressOrSuitInsteadOfSeparateTopBottom: { type: 'boolean' },
      needsHat: { type: 'boolean' },
      needsGlasses: { type: 'boolean' },
      needsBodyparts: { type: 'boolean' },
      needsEquipment: { type: 'boolean' },
    },
    required: [
      'characterName',
      'summary',
      'visualTraits',
      'proportionCalibration',
      'dossier',
      'phenotype',
      'visual3DHints',
      'slotQueries',
      'useDressOrSuitInsteadOfSeparateTopBottom',
      'needsHat',
      'needsGlasses',
      'needsBodyparts',
      'needsEquipment',
    ],
  };

  let stage1Text: string | undefined;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const stage1Interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction:
          'You are a MakeHuman & MPFB2 technical artist preparing characters for Blender and Godot Engine (Semi-Realistic Graphic Novel / Noir style like The Wolf Among Us and Arcane). Return strict JSON.',
        input: stage1Input,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: stage1Schema,
        },
        store: false,
      });
      stage1Text = stage1Interaction.output_text;
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const status = getHttpStatus(err);
      const isTransient =
        status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === null;
      if (attempt === 0 && isTransient) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      break;
    }
  }

  if (lastErr) {
    const status = getHttpStatus(lastErr);
    const detail = extractApiErrorMessage(lastErr);
    if (status === 429) {
      const rateErr = new Error(
        'Limite temporário de requisições da API Gemini atingido (429). Aguarde alguns segundos e tente novamente.'
      ) as Error & { statusCode?: number };
      rateErr.statusCode = 429;
      throw rateErr;
    }
    const cleanErr = new Error(
      `Falha ao analisar personagem${status ? ` (HTTP ${status})` : ''}: ${detail}`
    ) as Error & { statusCode?: number };
    if (status) cleanErr.statusCode = status;
    throw cleanErr;
  }

  if (!stage1Text) {
    throw new Error('Modelo não retornou análise do personagem.');
  }

  const stage1 = JSON.parse(stage1Text) as Stage1Analysis;

  // Retrieve real candidate assets from the live MakeHuman catalog
  const activeSlots: AssetSlot[] = ['hair', 'eyes', 'eyebrows', 'eyelashes', 'skin'];
  if (stage1.useDressOrSuitInsteadOfSeparateTopBottom) {
    activeSlots.push('dress_suit');
  } else {
    activeSlots.push('top', 'bottom');
  }
  activeSlots.push('shoes');
  if (stage1.needsHat || stage1.visual3DHints.hatStyle !== 'none') activeSlots.push('hat');
  if (stage1.needsGlasses || stage1.visual3DHints.hasGlasses) activeSlots.push('glasses');
  if (
    stage1.needsBodyparts ||
    stage1.visual3DHints.facialHair !== 'none' ||
    stage1.visual3DHints.hasHorns ||
    stage1.visual3DHints.hasWings ||
    stage1.visual3DHints.hasTail
  ) {
    activeSlots.push('bodyparts');
  }
  if (stage1.needsEquipment || stage1.visual3DHints.equipmentType !== 'none') {
    activeSlots.push('equipment');
  }
  activeSlots.push('pose');

  const styleExtraTokens: Record<string, string[]> = {
    top:
      stage1.visual3DHints.topStyle === 'coat'
        ? ['coat', 'trench', 'overcoat', 'long', 'jacket']
        : stage1.visual3DHints.topStyle === 'jacket'
          ? ['jacket', 'leather', 'blazer']
          : stage1.visual3DHints.topStyle === 'hoodie'
            ? ['hoodie', 'sweater', 'pullover']
            : stage1.visual3DHints.topStyle === 'suit'
              ? ['suit', 'blazer', 'jacket', 'shirt']
              : [stage1.visual3DHints.topStyle],
    bottom:
      stage1.visual3DHints.bottomStyle === 'tactical'
        ? ['cargo', 'pants', 'trousers', 'jeans']
        : [stage1.visual3DHints.bottomStyle, 'trousers'],
    shoes:
      stage1.visual3DHints.shoesStyle === 'dress_shoes'
        ? ['shoes', 'oxford', 'leather', 'loafer']
        : [stage1.visual3DHints.shoesStyle],
    hat: stage1.visual3DHints.hatStyle !== 'none' ? [stage1.visual3DHints.hatStyle, 'hat'] : [],
  };

  const candidatesBySlot: Record<string, MakeHumanAsset[]> = {};
  for (const slot of activeSlots) {
    const baseTokens =
      (stage1.slotQueries as Record<string, string[] | undefined>)[slot] || [];
    const extra = styleExtraTokens[slot] || [];
    const tokens = Array.from(new Set([...baseTokens, ...extra].map((t) => t.toLowerCase())));
    candidatesBySlot[slot] = searchCatalogCandidates(assets, slot, tokens, 10);
  }

  const targetCandidates = searchCatalogCandidates(
    assets,
    'target',
    [...stage1.visualTraits.join(' ').toLowerCase().split(/\s+/), 'ear', 'nose', 'cheek', 'hand'],
    12
  );

  // Fast deterministic asset selection from ranked MakeHuman catalog candidates
  // (avoids sequential 2nd LLM roundtrip that caused >30s proxy HTTP 502 timeouts)
  const slotColorMap: Record<string, string> = {
    hair: stage1.phenotype.hairColor || '#2B2220',
    eyebrows: stage1.phenotype.hairColor || '#2B2220',
    eyelashes: stage1.phenotype.hairColor || '#1C1917',
    eyes: stage1.phenotype.eyeColor || '#38BDF8',
    skin: stage1.phenotype.skinColor || '#D6A488',
    top: stage1.phenotype.topColor || '#263140',
    dress_suit: stage1.phenotype.topColor || '#263140',
    bottom: stage1.phenotype.bottomColor || '#1B2028',
    shoes: stage1.phenotype.shoesColor || '#14171D',
    hat: stage1.phenotype.accentColor || '#D97706',
    glasses: '#1E293B',
    bodyparts: stage1.phenotype.hairColor || stage1.phenotype.accentColor || '#2B2220',
    equipment: stage1.phenotype.accentColor || '#D97706',
    pose: '#64748B',
  };

  const matchedAssets: MappedAssetMatch[] = [];
  for (const slot of activeSlots) {
    const candidates = candidatesBySlot[slot] || [];
    const chosen = candidates[0];
    if (!chosen) continue;

    const alternatives = candidates.slice(1, 7);
    const queries = (stage1.slotQueries as Record<string, string[] | undefined>)[slot] || [];
    const hay = `${chosen.name} ${chosen.packSlug} ${chosen.keywords.join(' ')}`.toLowerCase();
    const hitCount = queries.filter((q) => hay.includes(q.toLowerCase())).length;
    const matchConfidence: 'exact' | 'close' | 'adapted' =
      hitCount >= 2 ? 'exact' : hitCount === 1 ? 'close' : 'adapted';
    const overrideHex = /^#[0-9a-fA-F]{6}$/.test(slotColorMap[slot] || '')
      ? slotColorMap[slot].toUpperCase()
      : '#64748B';

    matchedAssets.push({
      slot,
      slotLabel: SLOT_LABELS[slot] || slot,
      requestedTrait: queries.slice(0, 3).join(', ') || slot,
      matchConfidence,
      adaptationNotes: `Aplicar ${chosen.name} (${chosen.packSlug}) no MPFB2 com tint ${overrideHex}, manter Roughness alto (0.80–0.90) e reforçar dobras/nanquim no Krita/GIMP.`,
      materialOverrideHex: overrideHex,
      asset: chosen,
      alternatives,
    });
  }

  const stage2Targets = targetCandidates.slice(0, 4).map((t, idx) => {
    const lower = t.name.toLowerCase();
    let val = 0.28 - idx * 0.05;
    if (lower.includes('nose')) val = (stage1.phenotype.noseSize - 0.5) * 0.9;
    else if (lower.includes('cheek') || lower.includes('face'))
      val = (stage1.phenotype.faceWidth - 0.5) * 0.8;
    else if (lower.includes('jaw') || lower.includes('chin'))
      val = (stage1.phenotype.jawStrength - 0.5) * 0.8;
    return {
      targetName: t.name,
      value: Math.abs(val) < 0.08 ? 0.22 : val,
      pack: t.packSlug,
    };
  });

  const stage2 = {
    mpfbTargets: stage2Targets,
    blenderSteps: [] as string[],
  };

  const clamp01 = (v: number, fallback = 0.5) =>
    Math.max(0, Math.min(1, Number.isFinite(v) ? v : fallback));
  const safeHex = (hex: string | undefined, fallback: string) =>
    hex && /^#[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim().toUpperCase() : fallback;

  const hexToRgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  // Prevent image scanning from bleeding dark/colored clothing tones onto uniform skin
  const sanitizeSkinColor = (
    rawSkin: string | undefined,
    clothingHexes: string[],
    ethnicity: PhenotypeConfig['ethnicity'],
    descText: string
  ): string => {
    const defaultByEth: Record<PhenotypeConfig['ethnicity'], string> = {
      caucasian: '#DDA98E',
      african: '#7D4E38',
      asian: '#E2B694',
      mixed: '#C88E6D',
    };
    const fallback = defaultByEth[ethnicity] || '#D6A488';
    const candidate = safeHex(rawSkin, fallback);
    if (/(orc|demônio|demon|alien|pele azul|pele verde|pele cinza|pele roxa)/i.test(descText)) {
      return candidate;
    }
    const [r, g, b] = hexToRgb(candidate);
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

    // Human skin always has R >= G and R >= B with moderate luminance (not coat black/gray/blue/green)
    const isUnnaturalHue = b > r + 10 || g > r + 12 || (maxC - minC < 10 && lum < 0.55) || lum < 0.14;
    if (isUnnaturalHue) {
      return fallback;
    }
    for (const cHex of clothingHexes) {
      const [cr, cg, cb] = hexToRgb(cHex);
      const dist = Math.hypot(r - cr, g - cg, b - cb);
      if (dist < 32 && lum < 0.48) {
        return fallback;
      }
    }
    return candidate;
  };

  // Cross-calibrate headScale against measured head-to-body ratio for organic semi-realistic proportions
  const cal = stage1.proportionCalibration;
  const ratioBasedHeadScale = cal?.estimatedHeadToBodyRatio
    ? clamp01(0.95 - (cal.estimatedHeadToBodyRatio - 4.4) * 0.145, 0.46)
    : clamp01(stage1.phenotype.headScale, 0.46);
  const calibratedHeadScale = clamp01(
    clamp01(stage1.phenotype.headScale, 0.46) * 0.55 + ratioBasedHeadScale * 0.45,
    0.46
  );

  // Calibrate shoulder/gender curve gently with measured shoulderToHipRatio
  const ratioBasedGender = cal?.shoulderToHipRatio
    ? clamp01((cal.shoulderToHipRatio - 0.8) / 0.55, stage1.phenotype.gender)
    : clamp01(stage1.phenotype.gender);
  const calibratedGender = clamp01(
    clamp01(stage1.phenotype.gender) * 0.72 + ratioBasedGender * 0.28
  );

  const rawFacialHair = stage1.visual3DHints.facialHair || 'none';
  const calibratedFacialHairVolume =
    rawFacialHair === 'none'
      ? 0
      : clamp01(
          stage1.phenotype.facialHairVolume,
          rawFacialHair === 'stubble' ? 0.28 : rawFacialHair === 'mustache' ? 0.52 : 0.65
        );

  const cleanTopHex = safeHex(stage1.phenotype.topColor, '#263140');
  const cleanSecondaryHex = safeHex(
    stage1.phenotype.topSecondaryColor,
    safeHex(stage1.phenotype.accentColor, '#CBD5E1')
  );
  const cleanBottomHex = safeHex(stage1.phenotype.bottomColor, '#1B2028');
  const cleanShoesHex = safeHex(stage1.phenotype.shoesColor, '#14171D');
  const cleanAccentHex = safeHex(stage1.phenotype.accentColor, '#D97706');
  const cleanSkinHex = sanitizeSkinColor(
    stage1.phenotype.skinColor,
    [cleanTopHex, cleanSecondaryHex, cleanBottomHex, cleanAccentHex],
    stage1.phenotype.ethnicity || 'mixed',
    trimmedDesc
  );

  const phenotype: PhenotypeConfig = {
    ...stage1.phenotype,
    gender: calibratedGender,
    age: clamp01(stage1.phenotype.age),
    muscle: clamp01(stage1.phenotype.muscle),
    weight: clamp01(stage1.phenotype.weight),
    height: clamp01(stage1.phenotype.height),
    proportion: clamp01(stage1.phenotype.proportion),
    faceWidth: clamp01(stage1.phenotype.faceWidth, 0.5),
    jawStrength: clamp01(stage1.phenotype.jawStrength, 0.5),
    eyeSize: clamp01(stage1.phenotype.eyeSize, 0.48),
    eyeTilt: clamp01(stage1.phenotype.eyeTilt, 0.5),
    noseSize: clamp01(stage1.phenotype.noseSize, 0.5),
    headScale: calibratedHeadScale,
    hairVolume: clamp01(stage1.phenotype.hairVolume, 0.55),
    facialHairVolume: calibratedFacialHairVolume,
    coatOpenness: clamp01(
      stage1.phenotype.coatOpenness,
      stage1.visual3DHints.topStyle === 'coat' || stage1.visual3DHints.topStyle === 'jacket'
        ? 0.65
        : 0.35
    ),
    garmentFit: clamp01(
      stage1.phenotype.garmentFit,
      stage1.visual3DHints.topStyle === 'coat' ? 0.65 : 0.5
    ),
    skinColor: cleanSkinHex,
    hairColor: safeHex(stage1.phenotype.hairColor, '#2B2220'),
    eyeColor: safeHex(stage1.phenotype.eyeColor, '#38BDF8'),
    topColor: cleanTopHex,
    topSecondaryColor: cleanSecondaryHex,
    bottomColor: cleanBottomHex,
    shoesColor: cleanShoesHex,
    accentColor: cleanAccentHex,
  };

  const visual3DHints: Visual3DHints = {
    ...stage1.visual3DHints,
    topPattern: stage1.visual3DHints.topPattern || 'solid',
    neckAccessory: stage1.visual3DHints.neckAccessory || 'none',
    facialHair: rawFacialHair,
  };

  const mpfbTargets = (stage2.mpfbTargets || []).slice(0, 6).map((t) => {
    const matchedTarget = targetCandidates.find(
      (c) => c.name.toLowerCase() === t.targetName.toLowerCase()
    );
    return {
      targetName: t.targetName,
      value: Math.max(-1, Math.min(1, t.value)),
      pack: matchedTarget?.packSlug || t.pack,
      docUrl:
        matchedTarget?.docUrl ||
        `https://static.makehumancommunity.org/assets/assetpacks/${t.pack}.html`,
    };
  });

  return {
    characterName: stage1.characterName,
    summary: stage1.summary,
    visualTraits: stage1.visualTraits,
    dossier: stage1.dossier,
    phenotype,
    visual3DHints,
    matchedAssets,
    mpfbTargets,
    blenderSteps:
      stage2.blenderSteps && stage2.blenderSteps.length > 0
        ? stage2.blenderSteps
        : [
            'Camada 1 (MPFB2): Crie o humano base mantendo proporções anatômicas sólidas e aplique os sliders e assets listados.',
            'Camada 2 (Blender): Verifique topologia/UVs limpas, remova faces ocultas sob roupas e exporte como .glb/.gltf.',
            'Camada 3 (Krita/GIMP): Pinte o Albedo em estilo painterly com linhas de nanquim nos vincos e mantenha Roughness entre 0.75 e 0.95.',
            'Camada 4 (Godot Engine): Aplique os shaders uuh_noir_toon.gdshader e uuh_noir_outline.gdshader em Next Pass.',
          ],
  };
}
