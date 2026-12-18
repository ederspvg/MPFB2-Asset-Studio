export type AssetSlot =
  | 'hair'
  | 'eyes'
  | 'eyebrows'
  | 'eyelashes'
  | 'skin'
  | 'top'
  | 'bottom'
  | 'dress_suit'
  | 'shoes'
  | 'hat'
  | 'glasses'
  | 'bodyparts'
  | 'equipment'
  | 'target'
  | 'pose'
  | 'other';

export interface MakeHumanAsset {
  id: string;
  code: string;
  nodeId: string | null;
  name: string;
  assetType: string;
  slot: AssetSlot;
  packSlug: string;
  packTitle: string;
  packDescription: string;
  author: string;
  license: string;
  sourceUrl: string;
  docUrl: string;
  zipUrl: string;
  thumbnailFile: string;
  thumbnailUrl: string;
  keywords: string[];
}

export interface MakeHumanPack {
  slug: string;
  title: string;
  category: string;
  license: string;
  description: string;
  docUrl: string;
  zipMirror1: string;
  zipMirror2: string;
  sizeLabel: string;
  assetCount: number;
}

export interface MakeHumanDocPage {
  slug: string;
  title: string;
  section: string;
  url: string;
  summary: string;
  headings: string[];
  contentText: string;
  links: { label: string; url: string }[];
}

export interface PhenotypeConfig {
  gender: number;
  age: number;
  muscle: number;
  weight: number;
  height: number;
  proportion: number;
  // Granular facial & stylized cartoon proportions extracted from image/text (0..1, 0.5 = neutral)
  faceWidth: number;
  jawStrength: number;
  eyeSize: number;
  eyeTilt: number;
  noseSize: number;
  headScale: number;
  hairVolume: number;
  facialHairVolume: number;
  coatOpenness: number;
  garmentFit: number;
  ethnicity: 'caucasian' | 'african' | 'asian' | 'mixed';
  skinColor: string;
  hairColor: string;
  eyeColor: string;
  topColor: string;
  topSecondaryColor: string;
  bottomColor: string;
  shoesColor: string;
  accentColor: string;
}

export interface Visual3DHints {
  hairStyle:
    | 'short'
    | 'bob'
    | 'long'
    | 'ponytail'
    | 'afro'
    | 'spiky'
    | 'bald'
    | 'braided'
    | 'wolf_slick'
    | 'kof_flame'
    | 'tekken_jin'
    | 'seiya_mane'
    | 'seiya_flowing'
    | 'tekken_mohawk'
    | 'kof_mai'
    | 'undercut_noir';
  topStyle: 'tshirt' | 'shirt' | 'jacket' | 'coat' | 'hoodie' | 'armor' | 'dress' | 'suit' | 'tank';
  topPattern: 'solid' | 'gradient' | 'striped' | 'paneled';
  bottomStyle: 'pants' | 'shorts' | 'skirt' | 'dress_long' | 'tactical';
  shoesStyle: 'sneakers' | 'boots' | 'dress_shoes' | 'sandals' | 'barefoot';
  hatStyle: 'none' | 'cap' | 'fedora' | 'helmet' | 'hood' | 'crown';
  neckAccessory?: 'none' | 'scarf' | 'tie';
  hasGlasses: boolean;
  facialHair: 'none' | 'stubble' | 'mustache' | 'goatee' | 'beard';
  hasHorns: boolean;
  hasWings: boolean;
  hasTail: boolean;
  equipmentType: 'none' | 'sword' | 'staff' | 'bow' | 'bag' | 'shield' | 'tool';
  pose: 'a_pose' | 'relaxed' | 'action' | 'sitting';
}

export interface MappedAssetMatch {
  slot: AssetSlot;
  slotLabel: string;
  requestedTrait: string;
  matchConfidence: 'exact' | 'close' | 'adapted';
  adaptationNotes: string;
  materialOverrideHex: string;
  asset: MakeHumanAsset;
  alternatives: MakeHumanAsset[];
}

export interface MpfbTargetRecommendation {
  targetName: string;
  value: number;
  pack: string;
  docUrl: string;
}

export interface UuhDossier {
  ageBracket: string;
  statureNote: string;
  bodyBuild: string;
  facialStructure: string;
  hairVolume: string;
  clothingLayers: string[];
  texture2DNotes: string;
  godotShaderNotes: string;
}

export interface CharacterMappingResult {
  characterName: string;
  summary: string;
  visualTraits: string[];
  dossier?: UuhDossier;
  phenotype: PhenotypeConfig;
  visual3DHints: Visual3DHints;
  matchedAssets: MappedAssetMatch[];
  mpfbTargets: MpfbTargetRecommendation[];
  blenderSteps: string[];
}

export interface CatalogSummaryResponse {
  syncedAt: string;
  source: string;
  totalAssets: number;
  totalPacks: number;
  totalDocs: number;
  packs: MakeHumanPack[];
  slotCounts: Record<string, number>;
}
