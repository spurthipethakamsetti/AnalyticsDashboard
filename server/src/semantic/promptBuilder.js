import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SEMANTIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'semantic');
const load = (name) => JSON.parse(readFileSync(join(SEMANTIC_DIR, name), 'utf8'));

export const MAX_QUESTION_LENGTH = 500;

/** Loads the human-reviewed semantic files once. Only schema, definitions and examples are sent to the model, never row data. */
export function loadSemantic() {
  return { schema: load('schema.json'), metrics: load('metrics.json'), examples: load('examples.json') };
}

function describeColumn(c) {
  const values = c.values ? ` Allowed values: ${c.values.map((v) => `'${v}'`).join(', ')}.` : '';
  return `- ${c.name} (${c.type}): ${c.description}${values}`;
}

/**
 * Builds the chat messages for text-to-SQL. The user's question goes in the user
 * turn only; the system turn is built from reviewed files plus the data's date range.
 * @param {{question: string, bounds?: {min: string, max: string}, semantic?: ReturnType<typeof loadSemantic>}} args
 */
export function buildMessages({ question, bounds, semantic = loadSemantic() }) {
  const q = String(question ?? '').trim();
  if (!q) throw new Error('A question is required.');
  if (q.length > MAX_QUESTION_LENGTH) throw new Error(`Question is longer than ${MAX_QUESTION_LENGTH} characters.`);

  const { schema, metrics, examples } = semantic;
  const range = bounds?.max
    ? `The data covers event dates ${bounds.min} to ${bounds.max}. The last event date is ${bounds.max}: treat "today", "latest" and relative ranges ("last 7 days") relative to that date by using (SELECT MAX(EVENT_DATE) FROM ${schema.qualifiedName}), never CURRENT_DATE.`
    : schema.dataRange;

  const system = [
    `You translate questions about media analytics into a single read-only ${schema.dialect} SQL query.`,
    '',
    `You may query ONLY this relation: ${schema.qualifiedName}`,
    schema.description,
    'Columns:',
    ...schema.columns.map(describeColumn),
    '',
    range,
    '',
    'Business metrics (use these exact definitions):',
    ...metrics.map((m) => `- ${m.name} (also: ${m.synonyms.join(', ')}): ${m.sql}. ${m.description}`),
    '',
    'Rules:',
    '- Output exactly one SELECT statement (a WITH clause is allowed) and nothing else, optionally inside a ```sql fence.',
    `- Read only from ${schema.qualifiedName}. No other tables, schemas, stages or system functions.`,
    '- Never modify data or objects. No comments. No semicolons except an optional final one.',
    '- Always include a LIMIT of at most 1000 rows; use a smaller LIMIT for "top N" questions.',
    '- Give every computed column a readable lowercase alias such as views, watch_hours, ad_revenue.',
    "- Match text values exactly as listed above (e.g. PLATFORM = 'Smart TV', ACCESS_TYPE = 'Ad-supported').",
    '- If the question cannot be answered from these columns, output exactly: CANNOT_ANSWER',
    '',
    'Examples:',
    ...examples.flatMap((e) => [`Question: ${e.question}`, `SQL: ${e.sql}`, '']),
  ].join('\n');

  return { system, user: q };
}
