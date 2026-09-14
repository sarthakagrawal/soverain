import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Workbench } from "./workbench";
import { utf8 } from "./model";
import { productRoot } from "./stack";

export function createDemo(app:Workbench) {
  const exists=app.cases().find(c=>c.payload.demo);
  if(exists) return exists;
  const investigation=app.createCase("A claim, two editions","A guided example using synthetic research notes and legislative fixtures. Follow a changed funding figure back to the exact edition that supported it.",true);
  const id=investigation.id;
  const v1=app.capture({caseId:id,title:"Fieldwork funding memo",format:"rn",bytes:utf8(
    "#!renown/1.1\n# Fieldwork funding memo\n\n{<The fieldwork program supports independent coastal research. ^purpose>}\n\n"+
    "{<The maximum award is $10,000 per project. ^funding ^evidence>}\n\n"+
    "{<Applications close on September 30, 2026. ^deadline>}\n"),
    metadata:{title:"Fieldwork funding memo",authors:["Demo Research Office"],date:"2026-09-01",publisher:"Synthetic example"}}).version;
  const budget=app.createClaim(id,"The fieldwork award is capped at $10,000.");
  app.link({claimId:budget.id,versionId:v1.id,quotation:"The maximum award is $10,000 per project.",relation:"supports",
    reviewer:"Demo reader",rationale:"This was the published amount in the first synthetic edition."});
  const deadline=app.createClaim(id,"Applications close on September 30, 2026.");
  app.link({claimId:deadline.id,versionId:v1.id,quotation:"Applications close on September 30, 2026.",relation:"supports",
    reviewer:"Demo reader",rationale:"An exact quotation from the dated memo."});
  const v2=app.capture({caseId:id,sourceId:v1.payload.sourceId,expectedVersionId:v1.id,title:"Fieldwork funding memo",format:"rn",
    bytes:utf8("#!renown/1.1\n# Fieldwork funding memo\n\n{<The fieldwork program supports independent coastal research. ^purpose>}\n\n"+
      "{<The maximum award is $12,000 per project. ^funding ^evidence>}\n\n"+
      "{<Applications close on September 30, 2026. ^deadline>}\n\n{<The revised ceiling includes travel costs. ^clarification>}\n"),
    metadata:{...v1.payload.metadata,date:"2026-09-08"}}).version;
  app.link({claimId:budget.id,versionId:v2.id,quotation:"The maximum award is $12,000 per project.",relation:"contradicts",
    reviewer:"Demo reader",rationale:"The new edition changes the amount. The earlier supporting citation stays attached to edition one."});
  app.capture({caseId:id,title:"Fieldwork announcement",format:"html",
    bytes:utf8('<!doctype html><html><head><title>Fieldwork announcement</title><meta name="author" content="Demo Research Office"></head>'+
      '<body><h1>Fieldwork announcement</h1><p>The revised award ceiling includes travel costs.</p>'+
      '<p>Applicants should consult the current funding memo before submitting a proposal.</p></body></html>'),
    metadata:{title:"Fieldwork announcement",authors:["Demo Research Office"],date:"2026-09-08",publisher:"Synthetic example",type:"webpage"}});
  for(const [file,title] of [["bill.xml","Demonstration amendment instructions"],["code.xml","Demonstration baseline"]]) {
    app.capture({caseId:id,title:title!,format:"xml",bytes:readFileSync(join(productRoot,"legislation/tests/fixtures",file!)),
      metadata:{title:title!,authors:["Synthetic legislative fixture"],date:"2026-09-01"},currentThrough:"Synthetic fixture, not current law"});
  }
  return investigation;
}
