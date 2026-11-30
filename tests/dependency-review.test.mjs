import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parseV2Import, IMPORT_LIMIT_BYTES } from "../src/workspace.js";
import { dependencyReview } from "../src/dependency-review.js";
const file=new URL("../data/baseline.json",import.meta.url),{seed,workspace}=parseV2Import(readFileSync(file,"utf8"));
const calc=(opts={})=>dependencyReview(seed,workspace,{today:"2026-11-30",...opts});
test("baseline coverage and deadline inventory is reproducible",()=>{
  const r=calc(); assert.deepEqual(r.affectedDecisions,[]);assert.ok(r.evidence.some(c=>c.singleCitation));
  assert.ok(r.upcomingChecks.length);assert.ok(r.unresolvedOrOverdue.some(c=>c.id==="S-G03"));
  assert.ok(r.priorities.every(p=>p.sources.length));assert.deepEqual(r,calc());
});
test("publisher and source exclusions compose without duplicate votes or cross-role promotion",()=>{
  const r=calc({excludePublishers:["Circle"],excludeSources:["S-G01","S-G03"]});
  assert.equal(r.excludedSources.filter(x=>x==="S-G01").length,1);
  assert.ok(r.evidence.find(e=>e.id==="E-G01").lostSupportLinks);
  assert.ok(r.evidence.every(e=>e.role!=="context_only"||!e.lostSupportLinks));
  assert.ok(r.affectedAssumptions.length);assert.ok(r.affectedDecisions.length);
  assert.ok(r.publisherCoverage.find(p=>p.publisher==="Circle").onlyPublisherFor.includes("E-G01"));
  assert.deepEqual(calc().excludedSources,[]);
});
test("bounded date, exact publisher and own profile validation",()=>{
  for(const args of [{days:-1},{days:367},{today:"2026-02-30"},{profile:"toString"},{excludeSources:["no"]},{excludePublishers:["circle"]}])assert.throws(()=>calc(args));
  assert.deepEqual(calc({days:0}).upcomingChecks,[]);
});
test("format limit is measured in bytes before JSON parsing",()=>{
  assert.throws(()=>parseV2Import("é".repeat(IMPORT_LIMIT_BYTES/2+1)),/4 MB/);
});
test("CLI prints a usable scenario on stdout",()=>{
  const result=spawnSync(process.execPath,["scripts/dependency-review.mjs","data/baseline.json","--without-source","S-G03","--on","2026-11-30"],{cwd:new URL("..",import.meta.url),encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout).excludedSources,["S-G03"]);
});
