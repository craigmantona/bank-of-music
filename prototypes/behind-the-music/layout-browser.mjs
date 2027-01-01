import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'bom-layout-'));
try{
 const preview=join(dir,'review.html');
 execFileSync(process.execPath,[new URL('./layout-preview.mjs',import.meta.url).pathname,preview]);
 const html=readFileSync(preview,'utf8');
 // Test-only unsandboxed local fixture; the delivered file remains sandboxed.
 const testScript=`<script>
 const result=document.createElement('pre');result.id='browser-test';document.body.append(result);
 
 async function run(){
  for(const mobile of [false,true])for(let index=0;index<3;index++){
   setMobile(mobile);sel.selectedIndex=index;
   await new Promise(resolve=>{frame.addEventListener('load',resolve,{once:true});show()});
   let panel;for(let i=0;i<30;i++){panel=frame.contentDocument?.querySelector('.bom-metadata-panel:not([hidden])');if(panel)break;await new Promise(r=>setTimeout(r,50))}
   if(!panel)throw Error('missing panel '+index);
   const doc=frame.contentDocument,win=frame.contentWindow,grid=panel.querySelector('.bom-metadata-grid'),toggle=panel.querySelector('.bom-metadata-more');
   if(!panel.previousElementSibling.className.includes('hero')||!panel.nextElementSibling)throw Error('panel order');
   if(win.getComputedStyle(grid).gridTemplateColumns.split(' ').length!==(mobile?1:2))throw Error('grid '+mobile+' '+index);
   if(doc.documentElement.scrollWidth>win.innerWidth+2)throw Error('overflow '+mobile+' '+index+' '+doc.documentElement.scrollWidth+' / '+win.innerWidth);
   if(!toggle||toggle.getAttribute('aria-expanded')!=='false')throw Error('missing collapsed story');
   toggle.click();if(toggle.getAttribute('aria-expanded')!=='true'||doc.getElementById(toggle.getAttribute('aria-controls')).hidden)throw Error('read more');
   toggle.click();if(toggle.getAttribute('aria-expanded')!=='false')throw Error('read less');
  }
  result.textContent='BOM_BROWSER_PASS six responsive layouts and Read more';
 }
 run().catch(error=>{result.textContent='BOM_BROWSER_FAIL '+error.message});
 </script>`;
 writeFileSync(preview,html.replace('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"','').replace('</body></html>',testScript+'</body></html>'));
 const browser=process.env.BOM_CHROME||'google-chrome';
 const dom=execFileSync(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND','--window-size=1390,1000','--virtual-time-budget=12000','--dump-dom','file://'+preview],{encoding:'utf8',maxBuffer:8*1024*1024,timeout:45000,stdio:['ignore','pipe','ignore']});
 const result=dom.match(/<pre id="browser-test">([^<]+)<\/pre>/)?.[1];
 assert.equal(result,'BOM_BROWSER_PASS six responsive layouts and Read more',result||'Browser did not complete');
 console.log(result);
}finally{rmSync(dir,{recursive:true,force:true})}
