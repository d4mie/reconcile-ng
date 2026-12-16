/**
 * Turns a reconciliation exception into the Webhook Torture Chamber
 * scenario that would have caught it. The map itself is scenario-map.json
 * so the sister repo can share the same file.
 */
import map from './scenario-map.json';
import type { ExceptionType } from '../types';

export interface ScenarioRef {
  id: string;
  title: string;
  url: string;
}

export interface FindingLink {
  id: string;
  prevention: string;
  scenarios: ScenarioRef[];
}

interface Rule {
  exceptionType: string;
  match: 'type' | 'subtype' | 'prefix';
  subtype?: string;
  subtypePrefix?: string;
  finding: string;
}

const SISTER = 'https://github.com/d4mie/webhook-torture-chamber';

export function scenarioUrl(id: string): string {
  const scenario = map.scenarios[id as keyof typeof map.scenarios];
  if (!scenario) throw new Error(`Unknown torture-chamber scenario "${id}"`);
  return `${SISTER}/blob/${map.commit}/${map.sourcePath}#L${scenario.line}`;
}

export function findingFor(type: ExceptionType, subtype: string | null): FindingLink | null {
  const rules = map.rules as Rule[];
  const rule =
    rules.find((r) => r.exceptionType === type && r.match === 'subtype' && r.subtype === subtype) ??
    rules.find((r) => r.exceptionType === type && r.match === 'prefix' && subtype !== null && r.subtypePrefix !== undefined && subtype.startsWith(r.subtypePrefix)) ??
    rules.find((r) => r.exceptionType === type && r.match === 'type');
  if (!rule) return null;
  const finding = map.findings[rule.finding as keyof typeof map.findings];
  if (!finding) throw new Error(`Finding "${rule.finding}" is missing from scenario-map.json`);
  return {
    id: rule.finding,
    prevention: finding.prevention,
    scenarios: finding.scenarios.map((id) => {
      const scenario = map.scenarios[id as keyof typeof map.scenarios];
      if (!scenario) throw new Error(`Finding "${rule.finding}" names an unknown scenario "${id}"`);
      return { id, title: scenario.title, url: scenarioUrl(id) };
    }),
  };
}

/** Every exception must name a finding. A new subtype with no rule is a bug, not a quiet omission. */
export function requireFinding(type: ExceptionType, subtype: string | null): FindingLink {
  const found = findingFor(type, subtype);
  if (!found) throw new Error(`No finding for ${type}/${subtype ?? '-'}. Add a rule to packages/engine/src/findings/scenario-map.json.`);
  if (found.scenarios.length === 0) throw new Error(`Finding ${found.id} has no torture-chamber scenario.`);
  return found;
}

export const SISTER_SCENARIO_IDS = Object.keys(map.scenarios);

export const MAP_FINDING_IDS = Object.keys(map.findings);

/** Findings the books cannot show. They stay in the map so the torture chamber can point at them. */
export const TEST_ONLY_FINDING_IDS = MAP_FINDING_IDS.filter((id) => map.findings[id as keyof typeof map.findings].detectable === false);
