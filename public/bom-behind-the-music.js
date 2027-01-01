(function initialiseBehindTheMusic(){
  "use strict";
  const panels = new Set();
  const allowedHosts = new Set(["musicbrainz.org","www.wikidata.org","en.wikipedia.org","creativecommons.org","www.thebeatles.com"]);
  function safeUrl(value) {try{const u=new URL(value);return u.protocol==="https:"&&allowedHosts.has(u.hostname)&&!u.username&&!u.password&&!u.port?u.href:null;}catch{return null;}}
  function validKey(kind,key){return kind==="artist"?/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key):["album","song"].includes(kind)&&/^[1-9][0-9]{0,15}$/.test(key);}
  function el(name,text){const node=document.createElement(name);if(text!==undefined)node.textContent=text;return node;}
  function mount(root,{kind,key,invoke,admin=false,isCurrent=()=>true,enabled=window.BOM_METADATA_ENABLED===true}={}){
    key=String(key||"").toLowerCase();
    if(!enabled||!root||!validKey(kind,key)||typeof invoke!=="function")return null;
    const panel=el("details"); panel.className="bom-v1-album-section bom-metadata-panel";panel.append(el("summary","Behind the Music"));
    const body=el("div");body.className="bom-metadata-body";panel.append(body);
    const host=root.querySelector("article")||root;host.append(panel);
    for(const previous of panels) if(!previous.isConnected) panels.delete(previous);
    panels.add(panel);
    let inFlight=false,loaded=false;const current=()=>panel.isConnected&&isCurrent();
    const read=async(action,extra={})=>{const result=await invoke({action,kind,key,...extra});if(result?.error)throw Error("Metadata unavailable");return result.data??result;};
    function display(entry){
      body.replaceChildren();
      if(!entry){body.append(el("p","No reviewed write-up is available yet."));return;}
      if(entry.description)body.append(el("p",String(entry.description)));
      if(Array.isArray(entry.facts)&&entry.facts.length){const list=el("dl");for(const fact of entry.facts.slice(0,40)){if(!Array.isArray(fact)||fact.length!==2)continue;list.append(el("dt",String(fact[0])),el("dd",String(fact[1])));}body.append(list);}
      if(Array.isArray(entry.sources)){const sources=el("ul");sources.className="bom-metadata-sources";for(const source of entry.sources.slice(0,10)){const url=safeUrl(source.url);if(!url)continue;const li=el("li"),link=el("a",String(source.provider??"Source"));link.href=url;link.target="_blank";link.rel="noopener noreferrer";li.append(link,document.createTextNode(" · "+String(source.license??"")));const license=safeUrl(source.licenseUrl);if(license){const a=el("a","Licence");a.href=license;a.target="_blank";a.rel="noopener noreferrer";li.append(document.createTextNode(" · "),a);}if(source.note)li.append(document.createTextNode(" · "+String(source.note)));sources.append(li);}body.append(sources);}
    }
    async function edit(button){
      if(!admin||!current())return;button.disabled=true;
      try{
        const result=await read("draft");if(!current())return;
        if(!result.entry){body.append(el("p","No editable draft exists."));return;}
        const draft=result.entry;const label=el("label","Editorial draft (not published)");const field=el("textarea");field.maxLength=1200;field.value=draft.description??"";label.append(field);
        const save=el("button","Save draft");save.type="button";const status=el("p");status.setAttribute("role","status");
        save.addEventListener("click",async()=>{if(!current()||save.disabled)return;save.disabled=true;status.textContent="Saving…";try{const response=await read("save",{revision:draft.revision,description:field.value});if(!current())return;if(!Number.isSafeInteger(response.revision))throw Error("Could not save");draft.revision=response.revision;status.textContent="Draft saved. Published write-up unchanged.";}catch{if(current())status.textContent="Could not save. Reopen this page and retry.";}finally{if(current())save.disabled=false;}});
        body.append(label,save,status);
      }catch{if(current()){body.append(el("p","Draft unavailable."));button.disabled=false;}}
    }
    panel.addEventListener("toggle",async()=>{
      if(!panel.open||loaded||inFlight||!current())return;inFlight=true;body.textContent="Loading write-up…";
      try{const result=await read("read");if(!current())return;if(result.mode==="hidden"){panel.remove();return;}display(result.entry);if(admin){const button=el("button","Edit review draft");button.type="button";button.addEventListener("click",()=>edit(button));body.append(button);}loaded=true;}
      catch{if(current())body.textContent="Write-up unavailable. Close and reopen to retry.";}
      finally{inFlight=false;}
    });
    return panel;
  }
  window.BOMBehindTheMusic=Object.freeze({mount,reset(){for(const panel of panels)panel.remove();panels.clear();}});
})();
