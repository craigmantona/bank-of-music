import { createClient } from "npm:@supabase/supabase-js@2";
import { getAdminKey, requireAdminUser } from "../_shared/authorization.ts";

const service = createClient(Deno.env.get("SUPABASE_URL") || "", getAdminKey(), {
  auth: { persistSession: false, autoRefreshToken: false }
});
const allowed = new Set(["https://thebankofmusic.com","https://www.thebankofmusic.com","https://bank-of-music.pages.dev"]);
const validKey = (kind: unknown,key: unknown) => typeof key === "string" &&
  (kind === "artist" ? /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key) :
    (kind === "album" || kind === "song") && /^[1-9][0-9]{0,15}$/.test(key));
Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") || "";
  const headers = { "Access-Control-Allow-Origin": allowed.has(origin) ? origin : "https://thebankofmusic.com",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    "Cache-Control":"no-store","Vary":"Origin" };
  const json = (body: Record<string,unknown>,status=200) => Response.json(body,{status,headers});
  if (request.method==="OPTIONS") return new Response(null,{headers});
  if (request.method!=="POST") return json({error:"Method not allowed"},405);
  if (Deno.env.get("BOM_METADATA_ENABLED")!=="true") return json({mode:"hidden"});
  try {
    const text=await request.text();
    if (new TextEncoder().encode(text).length>4000) return json({error:"Request too large"},413);
    const body=JSON.parse(text);
    if (!body || !validKey(body.kind,body.key) || !["read","draft","save"].includes(body.action)) return json({error:"Invalid request"},400);
    const {data:gate,error:gateError}=await service.from("bom_metadata_gate").select("mode").eq("singleton",true).maybeSingle();
    if(gateError||!gate||!["admin_preview","live"].includes(gate.mode)) return json({mode:"hidden"});
    // Reject deleted or missing occurrences (artist keys are manually verified UUIDs in approved drafts).
    if(body.kind!=="artist"){
      const {data:target,error}=await service.from(body.kind==="album"?"albums":"songs").select("id,is_deleted").eq("id",body.key).maybeSingle();
      if(error||!target||target.is_deleted) return json({mode:gate.mode,entry:null});
    }
    const draft=body.action!=="read";
    if(draft||gate.mode==="admin_preview"){
      const auth=await requireAdminUser(request);
      if(!auth.ok) return json({error:"Administrator access required"},403);
      if(body.action==="save"){
        if(!Number.isSafeInteger(body.revision)||body.revision<1||typeof body.description!=="string"||!body.description.trim()||new TextEncoder().encode(body.description).length>2400) return json({error:"Invalid draft"},400);
        const {data,error}=await service.rpc("bom_metadata_save_draft",{p_kind:body.kind,p_key:body.key,p_revision:body.revision,p_description:body.description,p_editor:auth.userId});
        if(error||!data) return json({error:"Draft could not be saved; refresh and retry"},409);
        return json({revision:data,mode:gate.mode});
      }
    }
    const table=draft?"bom_metadata_drafts":"bom_metadata_published";
    if(!draft&&gate.mode!=="live") return json({mode:gate.mode,entry:null});
    const {data,error}=await service.from(table).select("description,facts,sources,revision").eq("kind",body.kind).eq("entity_key",body.key).maybeSingle();
    if(error) return json({error:"Metadata unavailable"},503);
    return json({mode:gate.mode,entry:data});
  }catch{return json({error:"Metadata unavailable"},400);}
});
