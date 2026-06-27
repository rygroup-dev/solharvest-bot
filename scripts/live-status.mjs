#!/usr/bin/env node
import 'dotenv/config';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { default: client } = await import(join(__dirname, '../src/solharvestClient.js'));

const rar = r => ({'mythic':'🔴','legendary':'🟠','epic':'🟣','rare':'🔵','uncommon':'🟢','common':'⚪'}[(r||'').toLowerCase()]||'⚪');

try {
  const state = await client.getGameState();
  const plots   = state?.farm?.plots   || state?.plots  || [];
  const pens    = state?.ranch?.pens   || state?.pens   || [];
  const bal     = state?.player?.offchainBalance ?? state?.player?.balance ?? 0;
  const pending = state?.farm?.pendingHC ?? state?.player?.pendingHC ?? 0;
  const alerts  = (state?.notifications||[]).filter(n=>!n.read).length;
  const world   = state?.world ?? {};
  const inv     = state?.player?.inventory ?? state?.inventory ?? {};
  const totalRate = [...plots,...pens].reduce((s,a)=>s+(parseFloat(a?.ratePerHour||a?.rate||0)),0);

  console.log('=== LIVE STATUS ===');
  console.log('HC Game      : ' + bal);
  console.log('Pending HC   : ' + parseFloat(pending||0).toFixed(4));
  console.log('Total Rate   : ' + totalRate.toFixed(3) + ' HC/h');
  console.log('Alerts       : ' + alerts);
  console.log('World        : ' + (world.season||'?') + ' / ' + (world.weather||'?') + ' (x' + (world.multiplier??world.globalMultiplier??'?') + ')');
  console.log('Inventory    : water=' + (inv.water||0) + ' feed=' + (inv.feed||0) + ' scarecrow=' + (inv.scarecrow||0) + ' fertilizer=' + (inv.fertilizer||0) + ' medicine=' + (inv.medicine||0));
  console.log('');
  console.log('=== CROPS (' + plots.length + ' plot) ===');
  if (!plots.length) { console.log('  (kosong)'); }
  else plots.forEach((p,i) => {
    const em = rar(p.rarity), name = p.name||p.type||'?', rarity = (p.rarity||'?').toUpperCase();
    const rate = parseFloat(p.ratePerHour||p.rate||0).toFixed(2);
    const life = p.remainingHours ?? p.lifespan ?? '?';
    const status = p.pest ? '🐛PEST' : p.dead ? '💀DEAD' : p.needsWater ? '💧WATER' : '✅OK';
    console.log('  [' + i + '] ' + em + ' ' + rarity + ' ' + name + ' | ' + rate + ' HC/h | life ' + life + 'h | ' + status);
  });
  console.log('');
  console.log('=== ANIMALS (' + pens.length + ' pen) ===');
  if (!pens.length) { console.log('  (kosong)'); }
  else pens.forEach((p,i) => {
    const em = rar(p.rarity), name = p.name||p.type||'?', rarity = (p.rarity||'?').toUpperCase();
    const rate = parseFloat(p.ratePerHour||p.rate||0).toFixed(2);
    const life = p.remainingHours ?? p.lifespan ?? '?';
    const status = p.sick ? '🤒SICK' : p.dead ? '💀DEAD' : p.needsFeed ? '🌾FEED' : '✅OK';
    console.log('  [' + i + '] ' + em + ' ' + rarity + ' ' + name + ' | ' + rate + ' HC/h | life ' + life + 'h | ' + status);
  });
  console.log('');
  console.log('STATUS_OK');
} catch(e) {
  console.error('ERR:', e.message);
  process.exit(1);
}
