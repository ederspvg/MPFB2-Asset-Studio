import type { CharacterMappingResult } from '../types/makehuman.ts';

function hexToRgbTuple(hex: string): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (Number.isNaN(num)) return '(0.5, 0.5, 0.5, 1.0)';
  const r = (((num >> 16) & 255) / 255).toFixed(3);
  const g = (((num >> 8) & 255) / 255).toFixed(3);
  const b = ((num & 255) / 255).toFixed(3);
  return `(${r}, ${g}, ${b}, 1.0)`;
}

export type MpfbRigPreset = 'game_engine' | 'default' | 'mixamo';

export function generateMpfbBlenderScript(
  mapping: CharacterMappingResult,
  rigPreset: MpfbRigPreset = 'game_engine'
): string {
  const p = mapping.phenotype;
  const safeSlug = mapping.characterName.toLowerCase().replace(/[^a-z0-9]+/g, '_');

  const ethWeights =
    p.ethnicity === 'african'
      ? { african: 0.85, asian: 0.05, caucasian: 0.1 }
      : p.ethnicity === 'asian'
        ? { african: 0.05, asian: 0.85, caucasian: 0.1 }
        : p.ethnicity === 'mixed'
          ? { african: 0.33, asian: 0.33, caucasian: 0.34 }
          : { african: 0.05, asian: 0.05, caucasian: 0.9 };

  const assetLines = mapping.matchedAssets
    .map(
      (m) =>
        `    {\n        "slot": "${m.slot}",\n        "code": "${m.asset.code}",\n        "name": "${m.asset.name}",\n        "pack": "${m.asset.packSlug}",\n        "asset_type": "${m.asset.assetType}",\n        "license": "${m.asset.license}",\n        "color_hex": "${m.materialOverrideHex}",\n        "doc_url": "${m.asset.docUrl}",\n        "zip_url": "${m.asset.zipUrl}",\n        "source_url": "${m.asset.sourceUrl}"\n    }`
    )
    .join(',\n');

  const targetLines = mapping.mpfbTargets
    .map((t) => `    ("${t.targetName}", ${t.value.toFixed(3)}),  # Pack: ${t.pack}`)
    .join('\n');

  const rawMorphs: Array<{ aliases: string[]; val: number; label: string }> = [
    { aliases: ['head-scale', 'head-size'], val: (p.headScale - 0.5) * 1.35, label: 'Escala da cabeça (headScale)' },
    { aliases: ['head-width', 'cheek-width', 'face-width'], val: (p.faceWidth - 0.5) * 1.5, label: 'Largura facial (faceWidth)' },
    { aliases: ['jaw-width', 'jaw-square', 'chin-width'], val: (p.jawStrength - 0.5) * 1.5, label: 'Força da mandíbula (jawStrength)' },
    { aliases: ['eye-scale', 'eyes-size'], val: (p.eyeSize - 0.5) * 1.4, label: 'Tamanho dos olhos (eyeSize)' },
    { aliases: ['eye-corner-outer', 'eye-tilt'], val: (p.eyeTilt - 0.5) * 1.4, label: 'Inclinação dos olhos (eyeTilt)' },
    { aliases: ['nose-scale', 'nose-width', 'nose-size'], val: (p.noseSize - 0.5) * 1.5, label: 'Proporção do nariz (noseSize)' },
    { aliases: ['shoulders-width', 'shoulder-dist'], val: (p.proportion - 0.5) * 1.2 + (p.gender - 0.5) * 0.35, label: 'Ombros / V-taper' },
  ];

  const scannedMorphLines = rawMorphs
    .filter((m) => Math.abs(m.val) > 0.04)
    .map(
      (m) =>
        `    (${JSON.stringify(m.aliases)}, ${Math.max(-1, Math.min(1, m.val)).toFixed(3)}),  # ${m.label}`
    )
    .join('\n');

  return `# -*- coding: utf-8 -*-
"""
MPFB2 (MakeHuman Plugin for Blender) - Pipeline UUH (Urbex Underground Hunters)
Estética: 3D Semi-Realista Graphic Novel / Noir (The Wolf Among Us / Arcane / KOF)
Personagem: ${mapping.characterName}
Rig Alvo: ${rigPreset} (pronto para Godot Engine 4 Skeleton3D)
Documentação oficial: https://static.makehumancommunity.org/mpfb/docs.html
Asset Packs: https://static.makehumancommunity.org/assets/assetpacks.html

Fluxo 99% Pronto para Godot:
1. Instale o add-on MPFB2 (Blender 3.6 ou Blender 4.2+ Extensions) e carregue os packs listados.
2. Execute este script no Scripting Workspace do Blender.
3. Ele cria a malha contínua MakeHuman, deforma segundo o escaneamento (macrodetails + etnia + alvos faciais/corporais),
   veste roupas/cabelo/olhos com reajuste (refit), aplica as cores UUH foscas, vincula o esqueleto (${rigPreset})
   com pesos reais e exporta o .glb pronto para animar no Godot 4.
"""

import bpy
import bmesh
import importlib
import os
import sys

RIG_PRESET = "${rigPreset}"  # Opções MPFB2: "game_engine", "default", "mixamo"
CLEAN_HIDDEN_BODY_FOR_GAME = True  # Remove faces ocultas/helpers após aplicar pesos do rig

PHENOTYPE_CONFIG = {
    "gender": ${p.gender.toFixed(3)},
    "age": ${p.age.toFixed(3)},
    "muscle": ${p.muscle.toFixed(3)},
    "weight": ${p.weight.toFixed(3)},
    "height": ${p.height.toFixed(3)},
    "proportion": ${p.proportion.toFixed(3)},
    "ethnicity": "${p.ethnicity}",
    "african": ${ethWeights.african.toFixed(3)},
    "asian": ${ethWeights.asian.toFixed(3)},
    "caucasian": ${ethWeights.caucasian.toFixed(3)},
    "skin_color_rgba": ${hexToRgbTuple(p.skinColor)},
    "hair_color_rgba": ${hexToRgbTuple(p.hairColor)},
    "eye_color_rgba": ${hexToRgbTuple(p.eyeColor)},
    "top_color_rgba": ${hexToRgbTuple(p.topColor)},
    "bottom_color_rgba": ${hexToRgbTuple(p.bottomColor)},
    "shoes_color_rgba": ${hexToRgbTuple(p.shoesColor)},
    "accent_color_rgba": ${hexToRgbTuple(p.accentColor)},
}

# Deformações proporcionais e faciais derivadas diretamente do escaneamento da imagem
SCANNED_MORPH_SLIDERS = [
${scannedMorphLines || '    # Nenhum desvio facial/proporcional fora do neutro'}
]

SELECTED_ASSETS = [
${assetLines}
]

RECOMMENDED_TARGETS = [
${targetLines || '    # Nenhum target adicional do catálogo'}
]


def import_mpfb_service(module_suffix, class_name):
    """Compatível com MPFB2 clássico (mpfb.services.*) e Blender 4.2+ Extensions (bl_ext.*.mpfb.services.*)."""
    for mod_name in list(sys.modules.keys()):
        if mod_name == module_suffix or mod_name.endswith("." + module_suffix):
            mod = importlib.import_module(mod_name)
            if hasattr(mod, class_name):
                return getattr(mod, class_name)
    try:
        mod = importlib.import_module(module_suffix)
        return getattr(mod, class_name)
    except Exception as exc:
        raise RuntimeError(
            "Add-on MPFB2 não encontrado/ativado no Blender. Instale em https://static.makehumancommunity.org/mpfb/downloads.html"
        ) from exc


def index_mpfb_targets(LocationService):
    """Indexa arquivos .target / .target.gz nativos do MPFB2 para deformação anatômica precisa."""
    target_dir = None
    try:
        target_dir = LocationService.get_mpfb_data("targets")
    except Exception:
        pass
    index = {}
    if target_dir and os.path.isdir(target_dir):
        for root, _, files in os.walk(target_dir):
            for fname in files:
                if fname.endswith(".target") or fname.endswith(".target.gz"):
                    stem = fname.replace(".target.gz", "").replace(".target", "").lower()
                    index[stem] = os.path.join(root, fname)
    return index


def apply_scanned_targets(basemesh, TargetService, LocationService):
    target_index = index_mpfb_targets(LocationService)
    applied = 0

    def try_apply_target(aliases, val):
        nonlocal applied
        if abs(val) < 0.03:
            return False
        for alias in aliases:
            key = alias.lower().replace(".target.gz", "").replace(".target", "")
            # 1) Match direto ou por par -incr/-decr
            direct = target_index.get(key)
            if not direct:
                suffix = "-incr" if val > 0 else "-decr"
                direct = target_index.get(key + suffix)
                if direct:
                    val_to_use = abs(val)
                else:
                    # Busca parcial segura por nome
                    candidates = [p for k, p in target_index.items() if key in k]
                    direct = candidates[0] if candidates else None
                    val_to_use = val
            else:
                val_to_use = val

            if direct:
                try:
                    TargetService.load_target(basemesh, direct, weight=float(val_to_use))
                    applied += 1
                    return True
                except Exception:
                    pass
            try:
                TargetService.set_target_value(basemesh, alias, float(val))
                applied += 1
                return True
            except Exception:
                continue
        return False

    for aliases, val in SCANNED_MORPH_SLIDERS:
        try_apply_target(aliases, val)

    for target_name, val in RECOMMENDED_TARGETS:
        try_apply_target([target_name], val)

    if applied > 0:
        try:
            TargetService.bake_targets(basemesh)
        except Exception:
            pass
    print(f"[UUH Pipeline] Targets aplicados ao basemesh: {applied}")


def tint_material_uuh(mat, rgba, is_matte=True):
    if not mat or not mat.use_nodes or not mat.node_tree:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf:
        return

    base_input = bsdf.inputs.get('Base Color')
    if base_input:
        if base_input.is_linked:
            orig_socket = base_input.links[0].from_socket
            mix_node = next((n for n in nt.nodes if n.name == 'UUH_ColorTint'), None)
            if not mix_node:
                mix_node = nt.nodes.new('ShaderNodeMix')
                mix_node.name = 'UUH_ColorTint'
                mix_node.data_type = 'RGBA'
                mix_node.blend_type = 'MULTIPLY'
                mix_node.inputs['Factor'].default_value = 0.72
                nt.links.new(orig_socket, mix_node.inputs[6])
                nt.links.new(mix_node.outputs[2], base_input)
            mix_node.inputs[7].default_value = rgba
        else:
            base_input.default_value = rgba

    if 'Roughness' in bsdf.inputs:
        bsdf.inputs['Roughness'].default_value = 0.86 if is_matte else 0.15
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.22 if is_matte else 0.55


def apply_uuh_scanned_materials(basemesh, attached_objects):
    """Aplica as cores isoladas do escaneamento (pele uniforme + roupas/olhos/cabelo) e Roughness fosco UUH."""
    for mat in basemesh.data.materials:
        tint_material_uuh(mat, PHENOTYPE_CONFIG["skin_color_rgba"], is_matte=True)

    slot_fallback_rgba = {
        "hair": PHENOTYPE_CONFIG["hair_color_rgba"],
        "eyebrows": PHENOTYPE_CONFIG["hair_color_rgba"],
        "eyelashes": PHENOTYPE_CONFIG["hair_color_rgba"],
        "eyes": PHENOTYPE_CONFIG["eye_color_rgba"],
        "top": PHENOTYPE_CONFIG["top_color_rgba"],
        "bottom": PHENOTYPE_CONFIG["bottom_color_rgba"],
        "dress_suit": PHENOTYPE_CONFIG["top_color_rgba"],
        "shoes": PHENOTYPE_CONFIG["shoes_color_rgba"],
        "hat": PHENOTYPE_CONFIG["accent_color_rgba"],
        "equipment": PHENOTYPE_CONFIG["accent_color_rgba"],
    }

    for slot, obj, hex_rgba in attached_objects:
        is_matte = slot not in ("eyes", "glasses")
        target_rgba = hex_rgba or slot_fallback_rgba.get(slot)
        if not target_rgba or not obj or not getattr(obj, "data", None):
            continue
        for mat in getattr(obj.data, "materials", []):
            tint_material_uuh(mat, target_rgba, is_matte=is_matte)


def hex_to_rgba_tuple(hex_str):
    clean = (hex_str or "").lstrip("#")
    if len(clean) != 6:
        return None
    r = int(clean[0:2], 16) / 255.0
    g = int(clean[2:4], 16) / 255.0
    b = int(clean[4:6], 16) / 255.0
    return (r, g, b, 1.0)


def clean_hidden_helper_geometry(basemesh):
    """Remove vértices helper/ocultos do MakeHuman DEPOIS do rigging para preservar os pesos de vértices."""
    if not basemesh or basemesh.type != 'MESH':
        return
    delete_groups = [
        vg.index for vg in basemesh.vertex_groups
        if vg.name.lower() == "delete" or "helper" in vg.name.lower()
    ]
    if not delete_groups:
        return
    bm = bmesh.new()
    bm.from_mesh(basemesh.data)
    deform_layer = bm.verts.layers.deform.active
    removed = 0
    if deform_layer:
        to_del = []
        for v in bm.verts:
            d = v[deform_layer]
            if any(d.get(gi, 0.0) > 0.5 for gi in delete_groups):
                to_del.append(v)
        if to_del and len(to_del) < len(bm.verts):
            bmesh.ops.delete(bm, geom=to_del, context='VERTS')
            removed = len(to_del)
    bm.to_mesh(basemesh.data)
    bm.free()
    for mod in list(basemesh.modifiers):
        if mod.type == 'MASK':
            basemesh.modifiers.remove(mod)
    print(f"[UUH Pipeline] Limpeza game-ready: {removed} vértices ocultos/helpers removidos.")


def build_mpfb2_character(export_glb_path=""):
    HumanService = import_mpfb_service("mpfb.services.humanservice", "HumanService")
    AssetService = import_mpfb_service("mpfb.services.assetservice", "AssetService")
    TargetService = import_mpfb_service("mpfb.services.targetservice", "TargetService")
    LocationService = import_mpfb_service("mpfb.services.locationservice", "LocationService")

    print(f"[UUH Pipeline] Criando basemesh contínua MakeHuman para: ${mapping.characterName}")
    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
    )

    macro_info = TargetService.get_default_macro_info_dict()
    macro_info["gender"] = PHENOTYPE_CONFIG["gender"]
    macro_info["age"] = PHENOTYPE_CONFIG["age"]
    macro_info["muscle"] = PHENOTYPE_CONFIG["muscle"]
    macro_info["weight"] = PHENOTYPE_CONFIG["weight"]
    macro_info["height"] = PHENOTYPE_CONFIG["height"]
    macro_info["proportions"] = PHENOTYPE_CONFIG["proportion"]
    macro_info["african"] = PHENOTYPE_CONFIG["african"]
    macro_info["asian"] = PHENOTYPE_CONFIG["asian"]
    macro_info["caucasian"] = PHENOTYPE_CONFIG["caucasian"]
    TargetService.reapply_macro_details(basemesh, macro_info)

    apply_scanned_targets(basemesh, TargetService, LocationService)

    attached_objects = []
    before_objs = set(bpy.data.objects)
    for item in SELECTED_ASSETS:
        print(f" -> [{item['slot']}] {item['name']} ({item['code']}) | Pack: {item['pack']}")
        asset_path = AssetService.find_asset_absolute_path(item["name"], asset_type=item["asset_type"])
        if asset_path:
            HumanService.add_mhclo_asset(asset_path, basemesh, asset_type=item["asset_type"])
            after_objs = set(bpy.data.objects)
            for new_obj in (after_objs - before_objs):
                if new_obj.type == 'MESH':
                    attached_objects.append((item["slot"], new_obj, hex_to_rgba_tuple(item.get("color_hex"))))
            before_objs = after_objs
        else:
            print(f"    [Aviso] Instale o pack '{item['pack']}' via {item['zip_url']}")

    if hasattr(HumanService, "refit"):
        try:
            HumanService.refit(basemesh)
        except Exception:
            pass

    apply_uuh_scanned_materials(basemesh, attached_objects)

    # Adiciona esqueleto padrão Godot/Game Engine e transfere pesos antes da limpeza de faces ocultas
    print(f"[UUH Pipeline] Aplicando esqueleto '{RIG_PRESET}' com skin weights...")
    try:
        rig = HumanService.add_builtin_rig(basemesh, RIG_PRESET, import_weights=True)
    except TypeError:
        rig = HumanService.add_builtin_rig(basemesh, RIG_PRESET)

    if CLEAN_HIDDEN_BODY_FOR_GAME:
        clean_hidden_helper_geometry(basemesh)

    bpy.context.view_layer.update()

    if export_glb_path:
        bpy.ops.object.select_all(action='DESELECT')
        if rig:
            rig.select_set(True)
            for child in rig.children_recursive:
                if child.type == 'MESH':
                    child.select_set(True)
        basemesh.select_set(True)

        bpy.ops.export_scene.gltf(
            filepath=export_glb_path,
            export_format='GLB',
            use_selection=True,
            export_apply=False,  # Mantém modificador Armature e skinning intactos para Godot 4!
            export_skins=True,
            export_all_influences=False,
            export_morph=True,
            export_animations=True,
            export_yup=True,
        )
        print(f"[UUH Pipeline] GLB com esqueleto e pesos exportado para Godot 4: {export_glb_path}")


if __name__ == "__main__":
    out_path = os.path.join(os.path.expanduser("~"), "${safeSlug}_uuh_rigged.glb")
    build_mpfb2_character(export_glb_path=out_path)
`;
}

export function generateMhmPreset(
  mapping: CharacterMappingResult,
  rigPreset: MpfbRigPreset = 'game_engine'
): string {
  const p = mapping.phenotype;
  const hair = mapping.matchedAssets.find((m) => m.slot === 'hair');
  const eyes = mapping.matchedAssets.find((m) => m.slot === 'eyes');
  const eyebrows = mapping.matchedAssets.find((m) => m.slot === 'eyebrows');
  const eyelashes = mapping.matchedAssets.find((m) => m.slot === 'eyelashes');
  const skin = mapping.matchedAssets.find((m) => m.slot === 'skin');
  const clothes = mapping.matchedAssets.filter((m) =>
    ['top', 'bottom', 'dress_suit', 'shoes', 'hat', 'glasses', 'equipment', 'bodyparts'].includes(m.slot)
  );

  const ethWeights =
    p.ethnicity === 'african'
      ? { african: 0.85, asian: 0.05, caucasian: 0.1 }
      : p.ethnicity === 'asian'
        ? { african: 0.05, asian: 0.85, caucasian: 0.1 }
        : p.ethnicity === 'mixed'
          ? { african: 0.33, asian: 0.33, caucasian: 0.34 }
          : { african: 0.05, asian: 0.05, caucasian: 0.9 };

  return `# MakeHuman / MPFB2 Model Preset (.mhm)
# Gerado por MPFB2 Asset Studio (Pipeline UUH) — ${mapping.characterName}
# Docs: https://static.makehumancommunity.org/mpfb/docs/makehuman/importing_via_mhm.html
version v1.2.0
name ${mapping.characterName.replace(/\s+/g, '_')}
skeleton ${rigPreset}.mhskel
modifier macrodetails/Gender ${p.gender.toFixed(4)}
modifier macrodetails/Age ${p.age.toFixed(4)}
modifier macrodetails-universal/Muscle ${p.muscle.toFixed(4)}
modifier macrodetails-universal/Weight ${p.weight.toFixed(4)}
modifier macrodetails-height/Height ${p.height.toFixed(4)}
modifier macrodetails-proportions/BodyProportions ${p.proportion.toFixed(4)}
modifier macrodetails/African ${ethWeights.african.toFixed(4)}
modifier macrodetails/Asian ${ethWeights.asian.toFixed(4)}
modifier macrodetails/Caucasian ${ethWeights.caucasian.toFixed(4)}
${skin ? `skinMaterial ${skin.asset.name}.mhmat` : ''}
${eyes ? `eyes HighPolyEyes ${eyes.asset.name}` : ''}
${eyebrows ? `eyebrows ${eyebrows.asset.name}` : ''}
${eyelashes ? `eyelashes ${eyelashes.asset.name}` : ''}
${hair ? `hair ${hair.asset.name}` : ''}
${clothes.map((c) => `clothes ${c.asset.name} # code: ${c.asset.code} | pack: ${c.asset.packSlug}`).join('\n')}
`;
}

export function generateGodotShaderPack(mapping: CharacterMappingResult): string {
  return `// ============================================================================
// 1. res://shaders/uuh_noir_toon.gdshader
// Pipeline UUH: Graphic Novel / Comic Noir (Estilo The Wolf Among Us)
// Personagem alvo: ${mapping.characterName}
// ============================================================================
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_toon, specular_toon;

uniform sampler2D albedo_texture : source_color, filter_linear_mipmap;
uniform sampler2D roughness_texture : hint_roughness_r, filter_linear_mipmap;
uniform sampler2D normal_texture : hint_normal, filter_linear_mipmap;

uniform vec4 albedo_tint : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform vec4 shadow_color : source_color = vec4(0.30, 0.32, 0.48, 1.0);
uniform float shadow_threshold : hint_range(0.0, 1.0) = 0.48;
uniform float shadow_smoothness : hint_range(0.01, 0.5) = 0.07;

uniform float hatch_strength : hint_range(0.0, 1.0) = 0.32;
uniform float hatch_scale : hint_range(0.5, 4.0) = 1.65;

uniform vec4 rim_warm_color : source_color = vec4(1.0, 0.66, 0.36, 1.0);
uniform vec4 rim_cool_color : source_color = vec4(0.28, 0.82, 0.98, 1.0);
uniform float rim_intensity : hint_range(0.0, 5.0) = 1.15;
uniform float rim_threshold : hint_range(0.0, 1.0) = 0.68;
uniform float rim_smoothness : hint_range(0.01, 0.5) = 0.10;

uniform float roughness_multiplier : hint_range(0.0, 1.0) = 0.88;
uniform float specular_intensity : hint_range(0.0, 1.0) = 0.22;

void fragment() {
	vec4 tex_color = texture(albedo_texture, UV) * albedo_tint;
	ALBEDO = tex_color.rgb;
	float rough = texture(roughness_texture, UV).r * roughness_multiplier;
	ROUGHNESS = clamp(rough, 0.05, 1.0);
	NORMAL_MAP = texture(normal_texture, UV).rgb;
}

void light() {
	float NdotL = dot(NORMAL, LIGHT) * 0.5 + 0.5;
	float light_ramp = smoothstep(
		shadow_threshold - shadow_smoothness,
		shadow_threshold + shadow_smoothness,
		NdotL * ATTENUATION
	);

	// Hachura comic-ink em screen-space nas zonas de sombra e terminador
	float diag_a = abs(fract((FRAGCOORD.x + FRAGCOORD.y) * 0.095 * hatch_scale) - 0.5);
	float diag_b = abs(fract((FRAGCOORD.x - FRAGCOORD.y) * 0.095 * hatch_scale) - 0.5);
	float hatch_primary = 1.0 - smoothstep(0.05, 0.13, diag_a);
	float hatch_cross = 1.0 - smoothstep(0.04, 0.11, diag_b);
	float shadow_zone = 1.0 - light_ramp;
	float deep_zone = 1.0 - smoothstep(shadow_threshold - 0.22, shadow_threshold - 0.05, NdotL * ATTENUATION);
	float ink_hatch = clamp(hatch_primary * shadow_zone + hatch_cross * deep_zone * 0.75, 0.0, 1.0);

	vec3 shaded_base = shadow_color.rgb * ALBEDO * (1.0 - ink_hatch * hatch_strength);
	vec3 diffuse = mix(shaded_base, ALBEDO * LIGHT_COLOR, light_ramp);
	DIFFUSE_LIGHT += diffuse;

	vec3 H = normalize(VIEW + LIGHT);
	float NdotH = max(dot(NORMAL, H), 0.0);
	float spec_power = mix(72.0, 6.0, ROUGHNESS);
	float spec = smoothstep(0.32, 0.44, pow(NdotH, spec_power)) * step(0.5, light_ramp);
	SPECULAR_LIGHT += spec * specular_intensity * LIGHT_COLOR * ATTENUATION;

	// Rim light de silhueta (quente âmbar à direita, frio ciano à esquerda)
	float fresnel = pow(1.0 - max(dot(NORMAL, VIEW), 0.0), 3.4);
	float rim_factor = smoothstep(
		rim_threshold - rim_smoothness,
		rim_threshold + rim_smoothness,
		fresnel
	);
	vec3 rim_tint = mix(rim_cool_color.rgb, rim_warm_color.rgb, smoothstep(-0.2, 0.2, NORMAL.x));
	DIFFUSE_LIGHT += rim_factor * rim_tint * rim_intensity * (0.35 + 0.65 * light_ramp) * ATTENUATION;
}


// ============================================================================
// 2. res://shaders/uuh_noir_outline.gdshader (Atribuir no Next Pass)
// ============================================================================
shader_type spatial;
render_mode unshaded, cull_front, depth_draw_opaque;

uniform vec4 outline_color : source_color = vec4(0.03, 0.035, 0.055, 1.0);
uniform float outline_width : hint_range(0.0005, 0.02) = 0.0032;

void vertex() {
	VERTEX += NORMAL * outline_width;
}

void fragment() {
	ALBEDO = outline_color.rgb;
}
`;
}

export function generateUuhDossierMarkdown(mapping: CharacterMappingResult): string {
  const p = mapping.phenotype;
  const d = mapping.dossier;
  return `# Dossiê Técnico UUH — ${mapping.characterName}
Pipeline: Referência Visual -> Texto Estruturado -> MakeHuman/MPFB2 -> Blender -> Krita/GIMP -> Godot Engine
Estética: 3D Semi-Realista Graphic Novel / Noir (The Wolf Among Us / Arcane / KOF)

## 1. Tradução Visual -> Texto Estruturado
- **Resumo:** ${mapping.summary}
- **Faixa Etária:** ${d?.ageBracket || `Macrodetail Age ${p.age.toFixed(2)}`}
- **Estatura:** ${d?.statureNote || `Macrodetail Height ${p.height.toFixed(2)}`}
- **Biotipo / Massa:** ${d?.bodyBuild || `Muscle ${p.muscle.toFixed(2)} / Weight ${p.weight.toFixed(2)}`}
- **Estrutura Facial:** ${d?.facialStructure || 'Morfologia humana sólida sem deformação cartoon exagerada'}
- **Cabelo (Volume / Corte):** ${d?.hairVolume || mapping.visual3DHints.hairStyle}
- **Camadas de Roupa:** ${d?.clothingLayers?.join(', ') || 'Camada base + sobreposição'}
- **Paleta Principal:** Pele \`${p.skinColor}\` · Cabelo \`${p.hairColor}\` · Olhos \`${p.eyeColor}\` · Superior \`${p.topColor}\` · Inferior \`${p.bottomColor}\` · Calçado \`${p.shoesColor}\`

## 2. Assets MakeHuman / MPFB2 Selecionados
${mapping.matchedAssets
  .map(
    (m) =>
      `- **${m.slotLabel}:** \`${m.asset.name}\` (\`${m.asset.code}\` · Pack \`${m.asset.packSlug}\` · ${m.asset.license})\n  - Adaptação: ${m.adaptationNotes}\n  - Docs: ${m.asset.docUrl}`
  )
  .join('\n')}

## 3. Notas de Pintura 2D (Krita / GIMP) & Shader Godot
- **Texturização 2D:** ${d?.texture2DNotes || 'Pintar Albedo com blocos de cor painterly e linhas de nanquim (ink lines) nos vincos. Manter Roughness alto (0.75 a 0.95) para pele e tecidos foscos.'}
- **Godot Shader:** ${d?.godotShaderNotes || 'Aplicar uuh_noir_toon.gdshader (shadow_smoothness 0.12–0.16) + uuh_noir_outline.gdshader no Next Pass (outline_width 0.0025).'}
`;
}

export function generateSkillMarkdown(totalAssets: number, totalPacks: number): string {
  return `---
name: makehuman-mpfb2-assets
description: >
  Conecta-se à documentação oficial do MakeHuman e MPFB2 (MakeHuman Plugin for
  Blender) em static.makehumancommunity.org para indexar todos os ${totalAssets}
  assets disponíveis em ${totalPacks} asset packs, mapear personagens no pipeline
  3D Semi-Realista Graphic Novel / Noir (Blender -> Krita -> Godot) e listar
  nome oficial, código, autor, licença e URLs de documentação e download.
---

# MakeHuman & MPFB2 Blender Asset Connector Skill

## 1. Fontes Oficiais Conectadas

- **Índice de Asset Packs:** \`https://static.makehumancommunity.org/assets/assetpacks.html\`
- **Páginas de Assets por Pack:** \`https://static.makehumancommunity.org/assets/assetpacks/<pack_slug>.html\`
- **Documentação MPFB2 (Blender):** \`https://static.makehumancommunity.org/mpfb/docs.html\`
- **Sistema de Assets MPFB2:** \`https://static.makehumancommunity.org/mpfb/docs/assets.html\`
- **Targets e Macrodetails:** \`https://static.makehumancommunity.org/mpfb/docs/assets/concept_targets.html\`
- **Roupas, Cabelo e Bodyparts:** \`https://static.makehumancommunity.org/mpfb/docs/assets/concept_clothes_hair_bodyparts.html\`

## 2. Pipeline de Produção 3D (MakeHuman -> Blender -> Godot)

1. **Camada 1 (Tradução Visual -> Texto & Morfologia):** Converter referência visual ou descrição em dossiê estruturado + sliders \`gender\`, \`age\`, \`muscle\`, \`weight\`, \`height\`, \`proportion\` (sem proporções cartoon exageradas) e buscar assets reais por slot.
2. **Camada 2 (Blender MPFB2):** Montar basemesh, aplicar assets e targets, higienizar malha/UVs e exportar \`.glb\` limpo.
3. **Camada 3 (Textura 2D Krita/GIMP):** Pintura *painterly* com linhas de nanquim (*ink lines*) nos vincos e \`Roughness\` alto (0.75–0.95) para pele/tecidos foscos.
4. **Camada 4 (Godot Engine):** Aplicar \`uuh_noir_toon.gdshader\` + \`uuh_noir_outline.gdshader\` em \`Next Pass\`.
`;
}
