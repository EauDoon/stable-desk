// Local dependency inventory, not a measure of source quality or independence.
import { validDate } from "./model.js";
import { projectWorkspace, sourceFreshness, reviewQueue, workspaceHead } from "./workspace.js";

const sorted = values => [...new Set(values)].sort();
const own = (obj, key) => Object.hasOwn(obj, key);
const values = records => Object.values(records).map(row => row.value);

export function dependencyReview(seed, workspace, options = {}) {
  const { profile = workspace.activeProfileId, today = new Date().toISOString().slice(0, 10),
    excludeSources = [], excludePublishers = [], days = 30 } = options;
  if (!validDate(today) || !Number.isInteger(days) || days < 0 || days > 366)
    throw new Error("Use a valid UTC date and a window of 0 to 366 days.");
  const projection = projectWorkspace(seed, workspace);
  if (!own(projection.profiles, profile)) throw new Error("Unknown profile.");
  const state = projection.profiles[profile], sources = values(state.sources), claims = values(state.evidence);
  const publishers = sorted(sources.map(s => s.publisher));
  for (const id of excludeSources) if (!own(state.sources, id)) throw new Error("Unknown source: " + id);
  for (const name of excludePublishers) if (!publishers.includes(name)) throw new Error("Unknown publisher: " + name);
  const excluded = new Set([...excludeSources, ...sources.filter(s => excludePublishers.includes(s.publisher)).map(s => s.id)]);
  const linked = ids => sorted(ids.flatMap(id => state.evidence[id]?.value.sourceIds ?? []));
  const evidence = claims.map(c => {
    const original = sorted(c.sourceIds), remaining = original.filter(id => !excluded.has(id));
    const activeSupport = c.status === "active" && c.sourceRole === "supports_statement";
    return { id: c.id, role: c.sourceRole, status: c.status, original, remaining,
      publishers: sorted(original.map(id => state.sources[id].value.publisher)),
      singleCitation: activeSupport && original.length === 1,
      lostAllCitations: original.length > 0 && remaining.length === 0,
      lostSupportLinks: activeSupport && original.length > 0 && remaining.length === 0 };
  }).sort((a,b) => a.id.localeCompare(b.id));
  const removed = new Set(evidence.filter(e => e.remaining.length < e.original.length).map(e => e.id));
  const impaired = new Set(evidence.filter(e => e.lostSupportLinks).map(e => e.id));
  const assumptions = values(state.assumptions).map(a => ({ id: a.id, priorityId: a.priorityId,
    affectedEvidence: sorted(a.evidenceIds.filter(id => removed.has(id))),
    lostSupport: sorted(a.evidenceIds.filter(id => impaired.has(id))) })).filter(a => a.affectedEvidence.length);
  const decisions = seed.decisions.map(d => ({
    id: d.id, priorityId: d.priorityId, directEvidence: sorted(d.evidenceIds.filter(id => removed.has(id))),
    viaAssumptions: sorted(assumptions.filter(a => a.priorityId === d.priorityId).map(a => a.id)),
  })).filter(d => d.directEvidence.length || d.viaAssumptions.length);
  const citations = new Map(sources.map(s=>[s.id,[]]));
  for(const row of evidence) for(const id of row.original) citations.get(id).push(row.id);
  const calendar = sources.map(s => ({ id:s.id, publisher:s.publisher, ...sourceFreshness(seed,state,s.id,today) }));
  const horizon = new Date(today + "T00:00:00Z"); horizon.setUTCDate(horizon.getUTCDate() + days);
  const until = horizon.toISOString().slice(0,10);
  return { format:"stable-desk-dependency-review.v1", date:today, profile, dataset:seed.meta.version,
    head:workspaceHead(workspace), excludedSources:sorted(excluded), evidence,
    publisherCoverage:publishers.map(p => {
      const ids = sources.filter(s => s.publisher === p).map(s => s.id);
      return {publisher:p, sources:sorted(ids), citedBy:sorted(ids.flatMap(id=>citations.get(id))),
        onlyPublisherFor:evidence.filter(e=>e.role==="supports_statement" && e.status==="active" && e.publishers.length===1 && e.publishers[0]===p).map(e=>e.id)};
    }),
    uncitedSources:sorted(sources.filter(s=>!citations.get(s.id).length).map(s=>s.id)),
    priorities:seed.priorities.map(p => ({id:p.id, sources:linked([...p.evidenceIds,...values(state.assumptions)
      .filter(a=>a.priorityId===p.id).flatMap(a=>a.evidenceIds)])})),
    affectedAssumptions:assumptions, affectedDecisions:decisions, reviewQueue:reviewQueue(seed,state,today),
    upcomingChecks:calendar.filter(s=>s.dueAt>today && s.dueAt<=until).sort((a,b)=>a.dueAt.localeCompare(b.dueAt)||a.id.localeCompare(b.id)),
    unresolvedOrOverdue:calendar.filter(s=>s.tone==="warn").map(s=>({id:s.id,label:s.label,dueAt:s.dueAt})),
    limits:"Snapshot links only. Publishers are exact recorded labels, not ownership groups. Context is not support. Lost citations do not prove a claim false or remaining citations true. Due dates are evaluated against the selected date, not a reconstructed historical workspace. Exclusions never modify records." };
}
