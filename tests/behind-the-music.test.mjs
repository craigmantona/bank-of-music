import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../bom-behind-the-music.js',import.meta.url),'utf8');
class Node {
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.isConnected=true;this.attributes={};this.classList={add:name=>this.className+=' '+name};}
 append(...nodes){for(const n of nodes)if(typeof n==='object')n.parentElement=this;this.children.push(...nodes);}
 after(node){const parent=this.parentElement;node.parentElement=parent;parent.children.splice(parent.children.indexOf(this)+1,0,node);}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 addEventListener(name,fn){this.events[name]=fn;}
 querySelector(selector){return this.children.find(x=>x.tag==='article'&&selector==='article'||x.className?.includes('hero')&&selector.includes('hero'))??null;}
 remove(){this.isConnected=false;if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
 setAttribute(name,value){this.attributes[name]=value;}
}
function harness(enabled=false){
 const queued=[];const window={BOM_METADATA_ENABLED:enabled,setTimeout:fn=>queued.push(fn)};
 vm.runInNewContext(source,{window,document:{createElement:t=>new Node(t),createTextNode:t=>t},URL});
 const root=new Node('root'),article=new Node('article'),hero=new Node('section'),tracks=new Node('section');hero.className='bom-v1-album-hero';tracks.className='tracks';article.append(hero,tracks);root.append(article);
 return {root,article,hero,tracks,mount:window.BOMBehindTheMusic.mount,reset:window.BOMBehindTheMusic.reset,queued};
}
test('off by default: no panel, scheduled work or metadata call',()=>{const {mount,root,article,queued}=harness();assert.equal(mount(root,{kind:'album',key:'1',invoke:()=>assert.fail()}),null);assert.equal(article.children.length,2);assert.equal(queued.length,0);});
test('independently mounts after hero before tracks; automatic read once; safe links',async()=>{const {mount,root,article,hero,tracks,queued}=harness(true);let calls=0;const panel=mount(root,{kind:'song',key:1,invoke:async()=>{calls++;return {mode:'live',entry:{description:'<script>no</script>',sources:[{provider:'bad',url:'javascript:alert(1)'},{provider:'MB',url:'https://musicbrainz.org/recording/1'}]}};}});assert.deepEqual(article.children,[hero,panel,tracks]);assert.equal(panel.hidden,true);assert.equal(calls,0);await queued[0]();await queued[0]();assert.equal(calls,1);assert.equal(panel.hidden,false);const body=panel.children[1];assert.equal(body.children[0].children[0].children[0].textContent,'<script>no</script>');assert.equal(body.children[1].children[1].children.length,1);});
test('visible intro and accessible read more reveal full story without fetching; facts beside prose',async()=>{const {mount,root,queued}=harness(true);const intro='This is a longer editorial introduction containing enough words to give the reader context before opening the full story.';const rest='An additional paragraph explains the background and recording details. It remains available in full.';let calls=0;const panel=mount(root,{kind:'album',key:1,invoke:async()=>{calls++;return {mode:'live',entry:{description:intro+' '+rest,facts:[['Year','1969'],['Artist','The Beatles']]}};}});await queued[0]();const grid=panel.children[1].children[0];const [prose,facts]=grid.children;const [first,more,toggle]=prose.children;assert.equal(first.textContent,intro);assert.equal(more.textContent,rest);assert.equal(more.hidden,true);assert.equal(toggle.attributes['aria-expanded'],'false');toggle.events.click();assert.equal(more.hidden,false);assert.equal(toggle.attributes['aria-expanded'],'true');toggle.events.click();assert.equal(more.hidden,true);assert.equal(calls,1);assert.equal(facts.children[1].children.length,4);});
test('account switching discards delayed response and invalid artist keys do not mount',async()=>{const {mount,root,queued}=harness(true);assert.equal(mount(root,{kind:'artist',key:'Queen',invoke:()=>assert.fail()}),null);let current=true,complete;const panel=mount(root,{kind:'album',key:1,isCurrent:()=>current,invoke:()=>new Promise(r=>complete=r)});const pending=queued[0]();current=false;complete({mode:'live',entry:{description:'Private'}});await pending;assert.equal(panel.children[1].children.length,0);assert.equal(panel.hidden,true);});
test('hidden and missing member records leave hero and tracks intact',async()=>{for(const result of [{mode:'hidden'},{mode:'live',entry:null}]){const {mount,root,queued,article,hero,tracks}=harness(true);mount(root,{kind:'album',key:1,invoke:async()=>result});await queued[0]();assert.deepEqual(article.children,[hero,tracks]);}});
test('metadata errors do not block detail; retry works',async()=>{const {mount,root,queued}=harness(true);let calls=0;const panel=mount(root,{kind:'album',key:1,invoke:async()=>++calls===1?{error:'offline'}:{mode:'live',entry:{description:'Recovered'}}});await queued[0]();assert.equal(panel.hidden,false);await panel.children[1].children[1].events.click();assert.equal(calls,2);assert.equal(panel.children[1].children[0].children[0].children[0].textContent,'Recovered');});
test('reset before scheduled request prevents it',async()=>{const {mount,root,queued,reset}=harness(true);mount(root,{kind:'album',key:1,invoke:()=>assert.fail()});reset();await queued[0]();});
