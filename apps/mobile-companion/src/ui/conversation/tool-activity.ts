// Spec 069 — pure, bounded parsing of the tool text history.ts already gives us.
// No frame, dependency or protocol data is invented: only the first line and a short subject.

import { isSensitiveKeyName, redactString } from '../../core/redact';
import type { Interpolate } from '../../../i18n';

export interface ToolActivity {
  /** Verb shown first: a raw tool name, or a localized fallback for a result/unknown row. */
  verb: string;
  /** Short subject, or null when the row does not carry one. Never invented. */
  subject: string | null;
  /** One-line detail for an expanded row; bounded and redacted. */
  detail: string | null;
  kind: 'call' | 'result';
}

const MAX_LINE = 200;
const MAX_SUBJECT = 80;
const MAX_DETAIL = 120;

function firstLine(text: string): string {
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '') return trimmed.replace(/\s+/g, ' ').slice(0, MAX_LINE);
  }
  return '';
}

function bound(value: string, max: number): string {
  const redacted = redactString(value.trim());
  return redacted.length > max ? `${redacted.slice(0, max - 1)}…` : redacted;
}

function quoted(value: string): string | null {
  const match = /"pattern"\s*:\s*"([^"]{1,200})"|'pattern'\s*:\s*'([^']{1,200})'/i.exec(value);
  const found = match?.[1] ?? match?.[2];
  return found === undefined || found === '' ? null : found;
}

function argsSubject(args: string): string | null {
  const pattern = quoted(args);
  if (pattern !== null) return pattern;
  // Spec 069 reviewer: choose by KEY. Never take a token/password/secret value as a subject.
  const fields: Array<{ key: string; value: string }> = [];
  const pair = /["']([A-Za-z_][A-Za-z0-9_-]{1,40})["']\s*:\s*["']([^"']{1,200})["']/g;
  for (const match of args.matchAll(pair)) {
    if (match[1] !== undefined && match[2] !== undefined) fields.push({ key: match[1], value: match[2] });
  }
  // Same normalization as core/redact: apiKey / API-KEY / api_key all match the same list.
  const normalise = (key: string): string => key.replace(/[-_\s]/g, '').toLowerCase();
  const preferred = ['path', 'file_path', 'command', 'pattern'].map(normalise);
  for (const key of preferred) {
    const found = fields.find((field) => normalise(field.key) === key && !isSensitiveKeyName(field.key));
    if (found !== undefined && found.value !== '') return found.value;
  }
  const safe = fields.find((field) => !isSensitiveKeyName(field.key) && field.value !== '');
  if (safe !== undefined) return safe.value;
  const plain = args.trim().replace(/^\{|\}$/g, '').trim();
  const first = plain.split(/\s+/)[0] ?? '';
  if (plain === '' || plain.startsWith('"') || plain.startsWith('{') || isSensitiveKeyName(first)) return null;
  const separator = first.search(/[=:]/);
  if (separator >= 0) {
    const key = first.slice(0, separator);
    const value = first.slice(separator + 1);
    // A key/value-shaped token is only safe when its LEFT side is an obviously display-safe key.
    const safeKeys = ['path', 'file', 'filepath', 'command', 'pattern'];
    if (isSensitiveKeyName(key) || !safeKeys.includes(normalise(key)) || value === '') return null;
    return value;
  }
  return first;
}

/**
 * `Grep · images`, `Read · index.mjs`, `Bash · npm test`. A text with no `<name> <args>` shape is a
 * tool RESULT (the preview), so it keeps its result meaning and never masquerades as a call.
 */
export function parseToolActivity(text: string, tr: Interpolate, toolKind?: 'call' | 'result'): ToolActivity {
  const line = firstLine(text);
  const result = (): ToolActivity => ({
    verb: tr('session.toolResult'),
    subject: line === '' ? null : bound(line, MAX_SUBJECT),
    detail: null,
    kind: 'result',
  });
  // Spec 069 reviewer: the SOURCE EVENT decides call vs result. Without local metadata we never
  // guess a call from text — a preview like "Found 12 matches" must stay a result.
  if (toolKind !== 'call') return result();
  const call = /^([A-Za-z][A-Za-z0-9_-]{1,40})\s+([\s\S]+)$/.exec(line);
  if (call === null) return result();
  const rawName = call[1];
  const args = call[2];
  if (rawName === undefined || args === undefined) {
    return { verb: tr('session.toolResult'), subject: null, detail: null, kind: 'result' };
  }
  const lower = rawName.toLowerCase();
  const verb = lower === 'grep' ? tr('session.toolGrep')
    : lower === 'read' ? tr('session.toolRead')
      : lower === 'bash' ? tr('session.toolBash')
        : rawName;
  let subject = argsSubject(args);
  // A plain `path=src/a.ts` preserves the caller's full path; JSON path values use the basename.
  const plainPath = /^\s*path[=:]/i.test(args);
  if (lower === 'read' && subject !== null && !plainPath) {
    const segments = subject.split(/[\\/]/).filter((part) => part !== '');
    subject = segments[segments.length - 1] ?? subject;
  }
  return {
    verb,
    subject: subject === null ? null : bound(subject, MAX_SUBJECT),
    // The detail is the bounded subject, never the raw argument dump (which can carry secrets).
    detail: subject === null ? null : bound(subject, MAX_DETAIL),
    kind: 'call',
  };
}

/** The compact one-line label used for collapsed groups and expanded rows alike. */
export function toolActivityLabel(activity: ToolActivity): string {
  return activity.subject === null ? activity.verb : `${activity.verb} · ${activity.subject}`;
}
