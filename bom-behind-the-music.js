(function initialiseBehindTheMusic(){
  "use strict";
  const panels = new Set();
  let nextId=0;
  const defer = callback => window.setTimeout(callback, 0);
  const allowedHosts = new Set(["musicbrainz.org","www.wikidata.org","en.wikipedia.org","creativecommons.org","www.thebeatles.com"]);
  function safeUrl(value) {try{const u=new URL(value);return u.protocol==="https:"&&allowedHosts.has(u.hostname)&&!u.username&&!u.password&&!u.port?u.href:null;}catch{return null;}}
  function validKey(kind,key){return kind==="artist"?/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key):["album","song"].includes(kind)&&/^[1-9][0-9]{0,15}$/.test(key);}
  function el(name,text){const node=document.createElement(name);if(text!==undefined)node.textContent=text;return node;}
  function mount(root,{kind,key,invoke,admin=false,isCurrent=()=>true,enabled=window.BOM_METADATA_ENABLED===true,schedule=defer}={}){
    key=String(key||"").toLowerCase();
    if(!enabled||!root||!validKey(kind,key)||typeof invoke!=="function")return null;
    const panel=el("section");panel.className="bom-metadata-panel";panel.hidden=true;
    const heading=el("h2","Behind the Music");heading.id="bom-metadata-heading-"+(++nextId);
    panel.setAttribute("aria-labelledby",heading.id);panel.append(heading);
    const body=el("div");body.className="bom-metadata-body";panel.append(body);
    const host=root.querySelector("article")||root;
    const hero=host.querySelector(".bom-v1-artist-hero, .bom-v1-album-hero");
    if(hero&&hero.parentElement===host)hero.after(panel);else host.append(panel);
    for(const previous of panels) if(!previous.isConnected) panels.delete(previous);
    panels.add(panel);
    let inFlight=false,loaded=false;const current=()=>panel.isConnected&&isCurrent();
    const read=async(action,extra={})=>{const result=await invoke({action,kind,key,...extra});if(result?.error)throw Error("Metadata unavailable");return result.data??result;};
    function display(entry){
      body.replaceChildren();
      if(!entry){body.append(el("p","No reviewed write-up is available yet."));return;}
      const grid=el("div");grid.className="bom-metadata-grid";
      const description=String(entry.description??"").trim();
      if(description){
        const prose=el("div");prose.className="bom-metadata-prose";
        // Keep the introduction in view; expand the full text without another request.
        const sentences=description.match(/^[\s\S]{70,240}?[.!?](?=\s|$)/);
        const boundary=sentences?.[0].length??description.lastIndexOf(" ",220);
        const split=description.length>150&&boundary>60&&boundary<description.length-24?boundary:description.length;
        const intro=el("p",description.slice(0,split));prose.append(intro);
        if(split<description.length){
          const more=el("p",description.slice(split).trimStart());more.id=heading.id+"-more";more.hidden=true;
          const toggle=el("button","Read more");toggle.type="button";toggle.className="bom-metadata-more";
          toggle.setAttribute("aria-controls",more.id);toggle.setAttribute("aria-expanded","false");
          toggle.addEventListener("click",()=>{more.hidden=!more.hidden;toggle.textContent=more.hidden?"Read more":"Read less";toggle.setAttribute("aria-expanded",String(!more.hidden));});
          prose.append(more,toggle);
        }
        grid.append(prose);
      }
      if(Array.isArray(entry.facts)&&entry.facts.length){
        const facts=el("div");facts.className="bom-metadata-facts";facts.append(el("h3","At a glance"));
        const list=el("dl");for(const fact of entry.facts.slice(0,40)){if(!Array.isArray(fact)||fact.length!==2||!fact[0]||!fact[1])continue;list.append(el("dt",String(fact[0])),el("dd",String(fact[1])));}
        if(list.children.length){facts.append(list);grid.append(facts);}
      }
      if(grid.children.length===1)grid.classList.add("bom-metadata-single");
      if(grid.children.length)body.append(grid);
      if(Array.isArray(entry.sources)){const sources=el("ul");sources.className="bom-metadata-sources";for(const source of entry.sources.slice(0,10)){if(!source)continue;const url=safeUrl(source.url);if(!url)continue;const li=el("li"),link=el("a",String(source.provider??"Source"));link.href=url;link.target="_blank";link.rel="noopener noreferrer";li.append(link,document.createTextNode(" · "+String(source.license??"")));const license=safeUrl(source.licenseUrl);if(license){const a=el("a","Licence");a.href=license;a.target="_blank";a.rel="noopener noreferrer";li.append(document.createTextNode(" · "),a);}if(source.note)li.append(document.createTextNode(" · "+String(source.note)));sources.append(li);}if(sources.children.length){const disclosure=el("details");disclosure.className="bom-metadata-attribution";disclosure.open=true;disclosure.append(el("summary","Sources & attribution"),sources);body.append(disclosure);}}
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
    async function load(){
      if(loaded||inFlight||!current())return;inFlight=true;
      try{
        const result=await read("read");if(!current())return;
        if(result.mode==="hidden"||(!result.entry&&!admin)){panel.remove();return;}
        display(result.entry);
        if(admin){const button=el("button","Edit review draft");button.type="button";button.addEventListener("click",()=>edit(button));body.append(button);}
        panel.hidden=false;loaded=true;
      }
      catch{if(current()){body.replaceChildren(el("p","Write-up unavailable."));const retry=el("button","Retry");retry.type="button";retry.addEventListener("click",load);body.append(retry);panel.hidden=false;}}
      finally{inFlight=false;}
    }
    // Core detail, ratings and tracks have already mounted; metadata never gates them.
    schedule(load);
    return panel;
  }
  window.BOMBehindTheMusic=Object.freeze({mount,reset(){for(const panel of panels)panel.remove();panels.clear();}});
})();
