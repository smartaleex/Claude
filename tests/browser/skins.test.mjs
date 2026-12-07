import { launch, ok, done } from '../lib.mjs';
const { b, p, errs, url } = await launch();
const URL = url + 'index.html';
await p.goto(URL,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1000);
ok(await p.evaluate(()=>document.documentElement.dataset.skin)==='paper','defaults to Paper');
ok(await p.evaluate(()=>getComputedStyle(document.body).fontFamily.includes('Public Sans')),'Paper body font is Public Sans');
await p.click('[data-act="settings"]'); await p.waitForTimeout(500);
ok((await p.$$('.sheet.on .skin-opt')).length===11,'eleven looks offered with live previews');
ok((await p.$$('.sheet.on .skin-opt.locked')).length===6,'six of them won from scratchies, locked until then');
for (const sk of ['instrument','poster','lichen','afterglow','paper']){
  await p.click(`.sheet.on [data-act="skin"][data-v="${sk}"]`); await p.waitForTimeout(500);
  const st = await p.evaluate(()=>({skin:document.documentElement.dataset.skin, saved:localStorage.getItem('alexhq:skin'), bg:getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), meta:document.querySelector('meta[name="theme-color"]').content, disp:getComputedStyle(document.querySelector('.disp, .page-h1')||document.body).fontFamily.split(',')[0]}));
  ok(st.skin===sk && st.saved===sk,`${sk}: applied and saved`);
  ok(st.meta.toLowerCase()===st.bg.toLowerCase(),`${sk}: status-bar colour follows the page (${st.meta})`);
  console.log('   display font:', st.disp);
  ok(!!(await p.$('.sheet.on')),`${sk}: sheet stays open after switching`);
}
await p.click('.sheet.on [data-act="skin"][data-v="lichen"]'); await p.waitForTimeout(300);
await p.click('.sheet.on [data-act="theme"][data-v="dark"]'); await p.waitForTimeout(400);
ok(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())==='#101612','Lichen dark applies');
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(900);
ok(await p.evaluate(()=>document.documentElement.dataset.skin+'/'+document.documentElement.dataset.theme)==='lichen/dark','skin and theme survive a reload');
// Afterglow: dark first, one ink per tool, wide heavy headlines
await p.evaluate(()=>{ localStorage.setItem('alexhq:skin','afterglow'); localStorage.setItem('alexhq:theme','auto'); });
await p.emulateMedia({ colorScheme:'dark' });
await p.reload({waitUntil:'domcontentloaded'}); await p.waitForTimeout(900);
const look = () => p.evaluate(()=>{ const r=getComputedStyle(document.documentElement), h=document.querySelector('.page-h1, .disp');
  return { bg:r.getPropertyValue('--bg').trim(), acc:r.getPropertyValue('--accent-1').trim(), h:h && getComputedStyle(h).color, st:h && getComputedStyle(h).fontStretch }; });
let lk = await look();
ok(lk.bg==='#1C1C1C' && lk.acc==='#A1A2F5','Afterglow follows the phone: night when the phone is dark, periwinkle on HQ: '+lk.bg+' '+lk.acc);
ok(lk.st==='125%' && lk.h==='rgb(161, 162, 245)','headline set wide, in the ink: '+lk.st+' '+lk.h);
for (const [app, ink] of [['fuel','#F7948B'],['day','#CDED74'],['forge','#8ED6EE'],['clear','#F09AC8']]){
  await p.evaluate(a=>window.navigate(a), app); await p.waitForTimeout(400);
  ok((await look()).acc===ink, `${app} takes its own ink (${ink})`);
}
await p.emulateMedia({ colorScheme:'light' }); await p.waitForTimeout(150);
lk = await look();
ok(lk.bg==='#F2F0F9' && lk.acc==='#A3336C','and switches to daytime with the phone, with the deep version of the ink: '+lk.bg+' '+lk.acc);
await p.evaluate(()=>{ document.documentElement.dataset.theme='dark'; }); await p.waitForTimeout(100);
ok((await look()).bg==='#1C1C1C','set to Dark, it stays night');
await p.evaluate(()=>{ document.documentElement.dataset.theme='auto'; });
// no hard-coded purples left in the computed UI
await p.evaluate(()=>window.navigate('forge')); await p.waitForTimeout(500);
const old = await p.evaluate(()=>{ const bad=['rgb(88, 80, 236)','rgb(91, 108, 246)','rgb(139, 92, 246)','rgb(79, 70, 229)']; let n=0; document.querySelectorAll('#view *').forEach(e=>{const cs=getComputedStyle(e); [cs.color,cs.backgroundColor,cs.borderTopColor].forEach(c=>{ if(bad.includes(c)) n++; }); }); return n; });
ok(old===0,'no leftover indigo/violet from the old palette on Training ('+old+')');
ok(errs.length===0,'no js errors '+(errs[0]||'')); await b.close();
done('skins');
