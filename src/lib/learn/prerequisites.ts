// A small, dependency-free prerequisite graph. Used for the public roadmap stages and for lesson
// prerequisites stored in the database, so a learner can be shown what is ready, what is locked and
// why, instead of following one fixed line.
//
// Prerequisites are guidance, not hard locks: the UI says what is missing but never stops a learner
// opening something.

export type PrerequisiteNode = { id: string; requires: readonly string[] };
export type PrerequisiteStatus = "done" | "ready" | "locked";

/** Every problem with a graph: unknown ids, self-references, duplicates and cycles. Empty means valid. */
export function graphProblems(nodes: readonly PrerequisiteNode[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const node of nodes) {
    if (ids.has(node.id)) problems.push(`"${node.id}" appears twice`);
    ids.add(node.id);
  }
  for (const node of nodes) {
    for (const required of node.requires) {
      if (required === node.id) problems.push(`"${node.id}" requires itself`);
      else if (!ids.has(required)) problems.push(`"${node.id}" requires unknown "${required}"`);
    }
  }
  const cycle = findCycle(nodes);
  if (cycle) problems.push(`cycle: ${cycle.join(" → ")}`);
  return problems;
}

/** One cycle as a list of ids (first id repeated at the end), or null when the graph is acyclic. */
export function findCycle(nodes: readonly PrerequisiteNode[]): string[] | null {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const state = new Map<string, "visiting" | "visited">();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    const seen = state.get(id);
    if (seen === "visited") return null;
    if (seen === "visiting") return [...path.slice(path.indexOf(id)), id];
    state.set(id, "visiting");
    path.push(id);
    for (const required of byId.get(id)?.requires ?? []) {
      if (!byId.has(required) || required === id) continue;
      const cycle = visit(required);
      if (cycle) return cycle;
    }
    path.pop();
    state.set(id, "visited");
    return null;
  };
  for (const node of nodes) {
    const cycle = visit(node.id);
    if (cycle) return cycle;
  }
  return null;
}

/** Would adding "`id` requires `required`" create a cycle? */
export function wouldCreateCycle(nodes: readonly PrerequisiteNode[], id: string, required: string) {
  if (id === required) return true;
  const next = nodes.some((n) => n.id === id)
    ? nodes.map((n) => (n.id === id ? { id, requires: [...n.requires, required] } : n))
    : [...nodes, { id, requires: [required] }];
  return findCycle(next) !== null;
}

/**
 * Prerequisites before dependents. Ties keep the order the nodes were given, so a graph that already
 * lists things in a sensible order comes back unchanged. Throws if the graph has a cycle.
 */
export function topologicalOrder<T extends PrerequisiteNode>(nodes: readonly T[]): T[] {
  const cycle = findCycle(nodes);
  if (cycle) throw new Error(`Prerequisite cycle: ${cycle.join(" → ")}`);
  const ids = new Set(nodes.map((n) => n.id));
  const placed = new Set<string>();
  const result: T[] = [];
  while (result.length < nodes.length) {
    const next = nodes.find((n) => !placed.has(n.id) && n.requires.every((r) => !ids.has(r) || r === n.id || placed.has(r)));
    if (!next) break; // unreachable once the cycle check has passed
    placed.add(next.id);
    result.push(next);
  }
  return result;
}

/** Every id that must come before `id`, directly or indirectly, in prerequisite order. */
export function allPrerequisites(nodes: readonly PrerequisiteNode[], id: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const found = new Set<string>();
  const walk = (current: string) => {
    for (const required of byId.get(current)?.requires ?? []) {
      if (found.has(required) || required === id) continue;
      found.add(required);
      walk(required);
    }
  };
  walk(id);
  return topologicalOrder(nodes).map((n) => n.id).filter((n) => found.has(n));
}

/** Direct prerequisites of `id` that are not done yet. */
export function missingPrerequisites(nodes: readonly PrerequisiteNode[], id: string, done: ReadonlySet<string>) {
  return (nodes.find((n) => n.id === id)?.requires ?? []).filter((required) => !done.has(required));
}

/** done = finished; ready = every prerequisite finished; locked = at least one prerequisite missing. */
export function prerequisiteStatus(nodes: readonly PrerequisiteNode[], done: ReadonlySet<string>) {
  const status = new Map<string, PrerequisiteStatus>();
  for (const node of nodes) {
    status.set(node.id, done.has(node.id) ? "done" : node.requires.every((r) => done.has(r)) ? "ready" : "locked");
  }
  return status;
}
