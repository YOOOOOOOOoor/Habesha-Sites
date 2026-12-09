import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import type { QueryResult } from "pg";
import type { DatabaseClient, ManagedDatabasePool } from "../../database/pool.js";
import { createApp } from "../../app.js";

const designConfig = { palette:{primary:"#1e3a2f",secondary:"#9a6b3b",background:"#faf9f6",surface:"#ffffff",text:"#1c1b18",mutedText:"#66665c",accent:"#b8834a",border:"#ded8ce"},typography:{preset:"editorial-serif",scale:"balanced",headingWeight:"medium"},globalStyle:{mode:"light",tone:"editorial",density:"balanced",sectionSpacing:"comfortable",contentWidth:"standard"},header:{alignment:"left",surface:"solid",navigationStyle:"underline"},hero:{layout:"split",imagePosition:"right",textAlignment:"left",overlay:"soft"},menu:{presentation:"editorial",columns:2,priceAlignment:"trailing",imagePlacement:"top",categoryNavigation:"tabs"},about:{layout:"split",imagePosition:"left",textAlignment:"left"},gallery:{presentation:"grid",columns:3,imageShape:"landscape"},contact:{layout:"split",alignment:"left",mapAction:"button"},footer:{presentation:"minimal",divider:"solid"},cards:{style:"soft",radius:"rounded"},responsive:{breakpoint:"standard",mobileNavigation:"drawer",mobileHeroOrder:"content-first",mobileMenuColumns:1} };
const templateRow=(id:string,visible:boolean,status:string)=>({template_id:id,display_name:id,description:"Visible sample design",design_config:designConfig,config_schema_version:1,supported_template_id:"cafe",supported_template_version:"3",status,is_visible:visible,generation_metadata:{provider:"gemini",model:"gemini-3.8-flash",compatibilityInstructionsVersion:"1.0.0",promptSha256:"a".repeat(64),generatedAt:"2026-11-19T00:00:00.000Z"},created_at:new Date("2026-11-19T00:00:00.000Z")});

test("public website-creation catalog exposes visible draft/active designs only and excludes generation metadata", async (context) => {
  const client: DatabaseClient={async query<Row extends Record<string,unknown>=Record<string,unknown>>(sql:string){
    if(sql==="BEGIN"||sql==="COMMIT"||sql==="ROLLBACK")return{rows:[],rowCount:0} as unknown as QueryResult<Row>;
    if(sql.startsWith("SELECT count(*)::int AS total FROM public.generated_cafe_templates"))return{rows:[{total:3}],rowCount:1} as unknown as QueryResult<Row>;
    if(sql.includes("FROM public.generated_cafe_templates template LEFT JOIN"))return{rows:[templateRow("generated-visible-draft",true,"draft"),templateRow("generated-visible-active",true,"active"),templateRow("generated-hidden",false,"draft"),templateRow("generated-archived",true,"archived")],rowCount:4} as unknown as QueryResult<Row>;
    throw new Error(`Unexpected SQL: ${sql}`);
  },release(){}};
  const pool:ManagedDatabasePool={async connect(){return client},async end(){}};
  const server=createServer(createApp({databasePoolProvider:()=>pool}));server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.ok(address&&typeof address!=="string");
  context.after(()=>new Promise<void>((resolve,reject)=>server.close((error)=>error?reject(error):resolve())));
  const response=await fetch(`http://127.0.0.1:${address.port}/api/v1/public/generated-templates`);
  assert.equal(response.status,200);
  const body=await response.json() as {data:{templates:Array<Record<string,unknown>>}};
  assert.deepEqual(body.data.templates.map((template)=>template.templateId),["generated-visible-draft","generated-visible-active"]);
  assert.equal(body.data.templates[0]?.designConfig!==undefined,true);
  assert.equal("generationMetadata" in body.data.templates[0]!,false);
});
