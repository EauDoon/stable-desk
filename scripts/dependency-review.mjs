import { parseArgs } from "node:util";
import { parseV2Import, IMPORT_LIMIT_BYTES } from "../src/workspace.js";
import { readBoundedUtf8 } from "./read-bounded.mjs";
import { dependencyReview } from "../src/dependency-review.js";

const usage = "node scripts/dependency-review.mjs FILE [--profile ID] [--on YYYY-MM-DD] [--days 0..366] [--without-source ID]... [--without-publisher NAME]...";
try {
  const { values, positionals } = parseArgs({allowPositionals:true, options:{
    help:{type:"boolean",short:"h"}, profile:{type:"string"}, on:{type:"string"}, days:{type:"string"},
    "without-source":{type:"string",multiple:true},"without-publisher":{type:"string",multiple:true}}});
  if(values.help) console.log(usage);
  else {
    if(positionals.length!==1 || (values.days!==undefined && !/^\d{1,3}$/.test(values.days))) throw new Error(usage);
    const raw = await readBoundedUtf8(positionals[0],IMPORT_LIMIT_BYTES);
    const {seed,workspace}=parseV2Import(raw.replace(/^\uFEFF/,""));
    const report=dependencyReview(seed,workspace,{profile:values.profile,today:values.on,days:values.days===undefined?30:Number(values.days),
      excludeSources:values["without-source"],excludePublishers:values["without-publisher"]});
    console.log(JSON.stringify(report,null,2));
  }
} catch(e) { console.error(e.message); process.exitCode=1; }
