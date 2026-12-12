import type { UserProfile } from '../db';
import type { QuitStats } from './stats';

/**
 * Generates a high-resolution (1080x1350) Botanical Journal milestone card as a PNG Blob.
 * Zero external dependencies — rendered with native Canvas 2D.
 */
export async function renderMilestoneCardBlob(
  profile: UserProfile,
  stats: QuitStats,
  includeWhy = true
): Promise<Blob> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Warm botanical paper ground
  ctx.fillStyle = '#f6f1e7';
  ctx.fillRect(0, 0, width, height);

  // Subtle organic washes
  const g1 = ctx.createRadialGradient(180, 140, 40, 180, 140, 640);
  g1.addColorStop(0, 'rgba(139, 184, 159, 0.24)');
  g1.addColorStop(1, 'rgba(139, 184, 159, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);

  const g2 = ctx.createRadialGradient(920, 1180, 30, 920, 1180, 560);
  g2.addColorStop(0, 'rgba(184, 97, 68, 0.14)');
  g2.addColorStop(1, 'rgba(184, 97, 68, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, width, height);

  // Outer botanical frame
  ctx.strokeStyle = 'rgba(59, 93, 76, 0.18)';
  ctx.lineWidth = 3;
  roundRect(ctx, 64, 64, width - 128, height - 128, 48);
  ctx.stroke();

  // Brand mark top-left
  ctx.fillStyle = '#3b5d4c';
  ctx.font = '600 32px Georgia, serif';
  ctx.fillText('CigMa', 120, 156);

  ctx.fillStyle = '#6c7d73';
  ctx.font = '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
  const dateStr = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, width - 120, 156);
  ctx.textAlign = 'left';

  // Botanical stem & twin leaves center emblem
  ctx.save();
  ctx.translate(width / 2, 310);
  ctx.strokeStyle = '#3b5d4c';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 74, -Math.PI * 0.28, Math.PI * 1.28, true);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.quadraticCurveTo(2, 0, 12, -38);
  ctx.stroke();

  ctx.fillStyle = 'rgba(59, 93, 76, 0.22)';
  ctx.beginPath();
  ctx.moveTo(2, 6);
  ctx.quadraticCurveTo(-34, -10, -14, -38);
  ctx.quadraticCurveTo(10, -36, 2, 6);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(6, 18);
  ctx.quadraticCurveTo(38, 4, 24, -22);
  ctx.quadraticCurveTo(4, -22, 6, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#b86144';
  ctx.beginPath();
  ctx.arc(54, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Hero figure
  ctx.textAlign = 'center';
  ctx.fillStyle = '#53635a';
  ctx.font = '600 28px -apple-system, BlinkMacSystemFont, sans-serif';
  const headlineLabel = stats.phase === 'tapering' ? 'Days to Quit Day' : 'Smoke-Free Progress';
  ctx.fillText(headlineLabel, width / 2, 470);

  ctx.fillStyle = '#1e2923';
  ctx.font = '600 132px Georgia, serif';
  const heroNum = stats.phase === 'tapering' ? String(stats.daysUntilQuit) : String(stats.days);
  ctx.fillText(heroNum, width / 2, 610);

  ctx.fillStyle = '#3b5d4c';
  ctx.font = '500 36px Georgia, serif';
  const heroUnit =
    stats.phase === 'tapering'
      ? stats.daysUntilQuit === 1
        ? 'day remaining in taper'
        : 'days remaining in taper'
      : stats.days === 1
        ? 'day smoke-free'
        : 'days smoke-free';
  ctx.fillText(heroUnit, width / 2, 672);

  // Stat cards grid (3 clean columns)
  const statsItems = [
    { label: 'Money saved', value: `${profile.currency}${stats.moneySaved.toFixed(0)}` },
    { label: 'Avoided', value: String(stats.cigarettesAvoided) },
    { label: 'Life regained', value: `${stats.lifeRegainedHours}h` }
  ];

  const boxW = 264;
  const boxH = 176;
  const gap = 24;
  const startX = (width - (boxW * 3 + gap * 2)) / 2;
  const boxY = 755;

  for (let i = 0; i < statsItems.length; i++) {
    const x = startX + i * (boxW + gap);
    ctx.fillStyle = 'rgba(252, 250, 245, 0.92)';
    roundRect(ctx, x, boxY, boxW, boxH, 32);
    ctx.fill();
    ctx.strokeStyle = 'rgba(59, 93, 76, 0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#53635a';
    ctx.font = '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(statsItems[i].label, x + boxW / 2, boxY + 66);

    ctx.fillStyle = '#1e2923';
    ctx.font = '600 44px Georgia, serif';
    ctx.fillText(statsItems[i].value, x + boxW / 2, boxY + 128);
  }

  // Personal "Why" quote block
  if (includeWhy && profile.whyQuitting.trim()) {
    ctx.fillStyle = '#3b5d4c';
    ctx.font = 'italic 30px Georgia, serif';
    const lines = wrapText(ctx, `“${profile.whyQuitting.trim()}”`, width - 260, 3);
    let y = 1040;
    for (const line of lines) {
      ctx.fillText(line, width / 2, y);
      y += 46;
    }
  }

  // Footer
  ctx.fillStyle = '#76877d';
  ctx.font = '500 24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${profile.name} · Next milestone: ${stats.nextMilestone.label}`, width / 2, height - 120);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export milestone card image'));
    }, 'image/png');
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}
