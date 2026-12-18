import type { CharacterMappingResult } from '../types/makehuman.ts';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2
) {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;
  let lineCount = 0;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[i];
      currentY += lineHeight;
      lineCount++;
      if (lineCount >= maxLines) break;
    } else {
      line = testLine;
    }
  }
  if (line && lineCount < maxLines) {
    ctx.fillText(line, x, currentY);
  }
}

export async function exportCharacterBlueprintSheetPng(
  renderDataUrl: string,
  mapping: CharacterMappingResult
): Promise<void> {
  const width = 1480;
  const height = 980;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = '#0B0F14';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  ctx.fillStyle = '#121821';
  ctx.fillRect(0, 0, width, 74);
  ctx.strokeStyle = '#242E3D';
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(width, 74);
  ctx.stroke();

  ctx.fillStyle = '#F59E0B';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillText('MAKEHUMAN / MPFB2 CHARACTER BLUEPRINT', 36, 30);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(mapping.characterName, 36, 58);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`static.makehumancommunity.org · ${mapping.matchedAssets.length} assets mapeados`, width - 36, 52);
  ctx.textAlign = 'left';

  // Left panel: 3D MakeHuman Render
  const leftX = 36;
  const leftY = 98;
  const leftW = 500;
  const leftH = 620;

  ctx.fillStyle = '#131820';
  ctx.fillRect(leftX, leftY, leftW, leftH);
  ctx.strokeStyle = '#263040';
  ctx.strokeRect(leftX, leftY, leftW, leftH);

  const renderImg = await loadImage(renderDataUrl);
  if (renderImg) {
    const scale = Math.min(leftW / renderImg.width, leftH / renderImg.height);
    const drawW = renderImg.width * scale;
    const drawH = renderImg.height * scale;
    const dx = leftX + (leftW - drawW) / 2;
    const dy = leftY + (leftH - drawH) / 2;
    ctx.drawImage(renderImg, dx, dy, drawW, drawH);
  }

  // Phenotype readout box below render
  const phenoY = leftY + leftH + 20;
  ctx.fillStyle = '#121821';
  ctx.fillRect(leftX, phenoY, leftW, 210);
  ctx.strokeStyle = '#263040';
  ctx.strokeRect(leftX, phenoY, leftW, 210);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Parâmetros Macrodetails (Phenotype MPFB2)', leftX + 18, phenoY + 28);

  const p = mapping.phenotype;
  const sliders: [string, number][] = [
    ['Gênero (Gender)', p.gender],
    ['Idade (Age)', p.age],
    ['Músculo (Muscle)', p.muscle],
    ['Peso (Weight)', p.weight],
    ['Altura (Height)', p.height],
    ['Proporção (Prop.)', p.proportion],
  ];

  sliders.forEach(([label, val], i) => {
    const rowY = phenoY + 56 + i * 24;
    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 12px "DM Sans", sans-serif';
    ctx.fillText(label, leftX + 18, rowY);

    const barX = leftX + 165;
    const barW = 240;
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(barX, rowY - 9, barW, 8);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(barX, rowY - 9, Math.round(barW * val), 8);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText(val.toFixed(2), barX + barW + 14, rowY);
  });

  // Right panel: Official Matched MakeHuman Assets Table
  const rightX = 564;
  const rightY = 98;
  const rightW = width - rightX - 36;

  ctx.fillStyle = '#121821';
  ctx.fillRect(rightX, rightY, rightW, 850);
  ctx.strokeStyle = '#263040';
  ctx.strokeRect(rightX, rightY, rightW, 850);

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '600 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Assets Oficiais MakeHuman / MPFB2 Selecionados', rightX + 20, rightY + 30);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '400 12px "DM Sans", sans-serif';
  wrapText(ctx, mapping.summary, rightX + 20, rightY + 52, rightW - 40, 17, 2);

  // Load thumbnails concurrently
  const itemsToDraw = mapping.matchedAssets.slice(0, 9);
  const thumbs = await Promise.all(
    itemsToDraw.map((item) =>
      item.asset.thumbnailFile
        ? loadImage(`/api/makehuman/thumb?file=${encodeURIComponent(item.asset.thumbnailFile)}`)
        : Promise.resolve(null)
    )
  );

  itemsToDraw.forEach((match, idx) => {
    const rowY = rightY + 95 + idx * 82;
    ctx.strokeStyle = '#1E2736';
    ctx.beginPath();
    ctx.moveTo(rightX + 16, rowY);
    ctx.lineTo(rightX + rightW - 16, rowY);
    ctx.stroke();

    // Thumbnail box
    const thumbSize = 60;
    ctx.fillStyle = '#0B0F14';
    ctx.fillRect(rightX + 20, rowY + 11, thumbSize, thumbSize);
    ctx.strokeStyle = '#2B3648';
    ctx.strokeRect(rightX + 20, rowY + 11, thumbSize, thumbSize);

    const img = thumbs[idx];
    if (img) {
      ctx.drawImage(img, rightX + 20, rowY + 11, thumbSize, thumbSize);
    } else {
      ctx.fillStyle = match.materialOverrideHex || '#475569';
      ctx.fillRect(rightX + 34, rowY + 25, 32, 32);
    }

    const textX = rightX + 94;
    ctx.fillStyle = '#F59E0B';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(
      `${match.slotLabel.toUpperCase()}  ·  CÓDIGO: ${match.asset.code}  ·  PACK: ${match.asset.packSlug}`,
      textX,
      rowY + 25
    );

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(match.asset.name, textX, rowY + 45);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 11px "DM Sans", sans-serif';
    wrapText(
      ctx,
      `Adaptação: ${match.adaptationNotes} | URL: ${match.asset.docUrl}`,
      textX,
      rowY + 63,
      rightW - 120,
      15,
      1
    );
  });

  const sheetUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = sheetUrl;
  a.download = `${mapping.characterName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_ficha_makehuman.png`;
  a.click();
}
