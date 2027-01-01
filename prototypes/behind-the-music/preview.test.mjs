import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
class Element {
  constructor(){this.children=[];this.events={};this.value='';this.textContent='';this.open=false;}
  replaceChildren(...children){this.children=children;if(children[0]?.value)this.value=children[0].value;}
  append(child){this.children.push(child);}
  addEventListener(event,fn){this.events[event]=fn;}
  fire(event){this.events[event]();}
}
test('standalone preview builds; selectors, expansion rendering, draft edit/reset and isolation work in DOM harness',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'btm-'));
 try{
 const target=join(dir,'preview.html');
 execFileSync(process.execPath,[new URL('./build-preview.mjs',import.meta.url).pathname,target]);
 const html=await readFile(target,'utf8');
 assert.match(html,/viewport/);assert.match(html,/max-width:560px/);assert.match(html,/<details id="about">/);
 const payload=html.match(/<script id="payload" type="application\/json">([\s\S]*?)<\/script>/)[1];
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 const ids=['payload','kind','entry','title','byline','state','description','facts','sources','note','edit','status','about','save','reset'];
 const elements=Object.fromEntries(ids.map(id=>[id,new Element()]));
 elements.payload.textContent=payload;elements.kind.value='artist';
 vm.runInNewContext(script,{document:{querySelector:()=>elements.payload,getElementById:id=>elements[id],createElement:()=>new Element()}});
 const {kind,entry,edit,save,reset,status,description}=elements;
 assert.equal(entry.children.length,10);
 kind.value='album';kind.fire('change');assert.equal(entry.children.length,20);
 kind.value='song';kind.fire('change');assert.equal(entry.children.length,100);
 const original=description.textContent;
 edit.value='Local private draft';save.fire('click');assert.match(status.textContent,/Not published/);assert.equal(description.textContent,original);
 const first=entry.value;entry.value=entry.children[1].value;entry.fire('change');assert.notEqual(edit.value,'Local private draft');entry.value=first;entry.fire('change');assert.equal(edit.value,'Local private draft');
 reset.fire('click');assert.equal(edit.value,original);
 }finally{await rm(dir,{recursive:true,force:true});}
});
