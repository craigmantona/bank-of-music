import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../bom-behind-the-music.js',import.meta.url),'utf8');
class Node {
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.isConnected=true;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 addEventListener(name,fn){this.events[name]=fn;}
 querySelector(){return null;}
 remove(){this.isConnected=false;}
 setAttribute(){}
}
function harness(enabled=false){const window={BOM_METADATA_ENABLED:enabled};vm.runInNewContext(source,{window,document:{createElement:t=>new Node(t),createTextNode:t=>t},URL});return {root:new Node('root'),mount:window.BOMBehindTheMusic.mount};}
test('off by default: no panel, no metadata call',()=>{const {mount,root}=harness();assert.equal(mount(root,{kind:'album',key:'1',invoke:()=>assert.fail()}),null);assert.equal(root.children.length,0);});
test('enabled panel fetches only on expansion, once; no untrusted href',async()=>{const {mount,root}=harness(true);let calls=0;const panel=mount(root,{kind:'song',key:1,invoke:async()=>{calls++;return {mode:'live',entry:{description:'<script>no</script>',sources:[{provider:'bad',url:'javascript:alert(1)'},{provider:'MB',url:'https://musicbrainz.org/recording/1'}]}};}});assert.equal(calls,0);panel.open=true;await panel.events.toggle();await panel.events.toggle();assert.equal(calls,1);const body=panel.children[1];assert.equal(body.children[0].textContent,'<script>no</script>');assert.equal(body.children[1].children.length,1);});
test('account switching discards delayed response and invalid artist keys do not mount',async()=>{const {mount,root}=harness(true);assert.equal(mount(root,{kind:'artist',key:'Queen',invoke:()=>assert.fail()}),null);let current=true,complete;const panel=mount(root,{kind:'album',key:1,isCurrent:()=>current,invoke:()=>new Promise(r=>complete=r)});panel.open=true;const pending=panel.events.toggle();current=false;complete({mode:'live',entry:{description:'Private'}});await pending;assert.equal(panel.children[1].children.length,0);});
