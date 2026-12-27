import fs from 'fs';
let pass=0, fail=0;
const ok=(c,m)=>{c?pass++:fail++; console.log((c?'PASS ':'FAIL ')+m)};
const read=p=>fs.readFileSync(p,'utf8');
const site=read('server/site-url.ts');
ok(site.includes("process.env.PUBLIC_SITE_URL || 'https://veddbuild.xyz'"),'constant defaults .xyz, env flippable');
const surfaces={
 'Ambassador Prime':'server/services/ambassador-prime.ts',
 'Persona Engine':'server/services/persona-content-engine.ts',
 'Lead Hunter':'server/services/lead-hunter.ts',
 'welcome emails':'server/email.ts',
 'blog':'server/services/blog-seo.ts',
 'certificates':'server/certificate-service.ts',
};
for(const [name,p] of Object.entries(surfaces)){
  const t=read(p);
  ok(t.includes('PUBLIC_SITE_URL')||t.includes('PUBLIC_SITE_HOST'),name+' uses constant');
  const bad=t.split('\n').filter(l=>l.includes('veddbuild.com')&&!l.includes('HTTP-Referer')&&!l.includes('noreply@veddbuild.com')&&!l.includes('User-Agent'));
  ok(bad.length===0,name+' no user-facing .com'+(bad.length?': '+bad[0].trim():''));
}
const amb=read(surfaces['Ambassador Prime']);
ok(amb.includes('${PUBLIC_SITE_URL}/auth?ref='),'ambassador referral .xyz');
ok((amb.match(/Never invent/g)||[]).length>=2,'invented-stats ban in stat+proof slots');
ok(read('server/services/blog-og-image.ts').includes('${PUBLIC_SITE_HOST}/blog'),'blog og host .xyz');
ok(read('client/public/sw.js').includes('vedd-v444'),'SW v444');
console.log(`\n${pass}/${pass+fail}`);
process.exit(fail?1:0);
