import type { Json } from "@/lib/db/schema";
import { parseReference, type Reference } from "./template";

// A small language for conditions, parsed by hand. There is no eval and no way to call a function, so the
// worst a condition can do is compare two values.
//   {{qualify.output.category}} == 'HOT' && {{qualify.output.score}} > 80

export type Comparison = "==" | "!=" | ">" | ">=" | "<" | "<=" | "contains";
export type Expression =
  | { kind: "value"; value: string | number | boolean | null }
  | { kind: "reference"; reference: Reference }
  | { kind: "not"; of: Expression }
  | { kind: "and" | "or"; left: Expression; right: Expression }
  | { kind: "compare"; operator: Comparison; left: Expression; right: Expression };

/** A message for the person who wrote the condition. */
export class ExpressionError extends Error {}

type Token = { type: "reference" | "string" | "number" | "word" | "operator"; text: string };
const TOKEN = /\s*(?:\{\{([^{}]*)\}\}|'([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?)(?![\w.])|([A-Za-z]+)|(&&|\|\||[=!<>]=|[<>!()]))/y;
const COMPARISONS = new Set(["==", "!=", ">", ">=", "<", "<=", "contains"]);
const MAX_DEPTH = 50;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.trimEnd().length) {
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      const rest = source.slice(start).trim();
      if (/^=(?!=)/.test(rest)) throw new ExpressionError("Pakai == untuk membandingkan, bukan satu tanda =.");
      if (/^['"]/.test(rest)) throw new ExpressionError("Ada tanda kutip yang belum ditutup.");
      if (rest.startsWith("{{")) throw new ExpressionError("Ada {{ yang belum ditutup dengan }}.");
      throw new ExpressionError(`"${rest.slice(0, 12)}" tidak dikenali.`);
    }
    const [, reference, single, double, number, word, operator] = match;
    if (reference !== undefined) tokens.push({ type: "reference", text: reference });
    else if (single !== undefined || double !== undefined) {
      const text = single ?? double!;
      if (text.includes("{{")) throw new ExpressionError("Hapus tanda kutip di sekitar {{…}}.");
      tokens.push({ type: "string", text });
    } else if (number !== undefined) tokens.push({ type: "number", text: number });
    else if (word !== undefined) tokens.push({ type: "word", text: word });
    else tokens.push({ type: "operator", text: operator! });
  }
  return tokens;
}

/** Parses a condition, or throws an ExpressionError that says what to change. */
export function parseExpression(source: string): Expression {
  const tokens = tokenize(source);
  let at = 0;
  let depth = 0;
  const take = (text: string) => (tokens[at]?.type === "operator" && tokens[at]?.text === text ? Boolean(++at) : false);

  function or(): Expression {
    let left = and();
    while (take("||")) left = { kind: "or", left, right: and() };
    return left;
  }
  function and(): Expression {
    let left = not();
    while (take("&&")) left = { kind: "and", left, right: not() };
    return left;
  }
  function not(): Expression {
    if (++depth > MAX_DEPTH) throw new ExpressionError("Kondisinya terlalu bertingkat.");
    const result: Expression = take("!") ? { kind: "not", of: not() } : compare();
    depth--;
    return result;
  }
  function compare(): Expression {
    const left = value();
    const operator = tokens[at];
    if (!operator || operator.type === "string" || !COMPARISONS.has(operator.text)) return left;
    at++;
    const result: Expression = { kind: "compare", operator: operator.text as Comparison, left, right: value() };
    if (tokens[at] && COMPARISONS.has(tokens[at]!.text) && tokens[at]!.type !== "string") throw new ExpressionError("Pisahkan dua perbandingan dengan && atau ||.");
    return result;
  }
  function value(): Expression {
    if (take("(")) {
      const inner = or();
      if (!take(")")) throw new ExpressionError("Ada tanda kurung yang belum ditutup.");
      return inner;
    }
    const token = tokens[at++];
    if (!token) throw new ExpressionError("Kondisinya belum selesai. Tambahkan nilai di akhir.");
    if (token.type === "reference") return { kind: "reference", reference: parseReference(token.text) };
    if (token.type === "string") return { kind: "value", value: token.text };
    if (token.type === "number") return { kind: "value", value: Number(token.text) };
    if (token.text === "true" || token.text === "false") return { kind: "value", value: token.text === "true" };
    if (token.text === "null") return { kind: "value", value: null };
    if (token.type === "word") throw new ExpressionError(`Beri tanda kutip pada teks: '${token.text}'.`);
    throw new ExpressionError(`Ada nilai yang kurang sebelum ${token.text}.`);
  }

  const result = or();
  if (at < tokens.length) throw new ExpressionError(`"${tokens[at]!.text}" tidak pada tempatnya. Sambungkan dengan && atau ||.`);
  return result;
}

/** Missing data counts as empty, so {{order.output.body.email}} != '' is false when there is no email at all. */
const isEmpty = (v: Json) => v === null || v === "";
const isNumeric = (v: Json): v is number | string => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)));

function equal(a: Json, b: Json): boolean {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b);
  // Forms send numbers as text, so '5' and 5 are the same here. Two texts are compared as text.
  if (typeof a !== typeof b && isNumeric(a) && isNumeric(b)) return Number(a) === Number(b);
  if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return typeof a === typeof b ? a === b : String(a) === String(b);
}

function compare(operator: Comparison, a: Json, b: Json): boolean {
  if (operator === "==") return equal(a, b);
  if (operator === "!=") return !equal(a, b);
  if (operator === "contains") return Array.isArray(a) ? a.some((item) => equal(item, b)) : !isEmpty(a) && !isEmpty(b) && typeof a !== "object" && String(a).includes(String(b));
  const [x, y] = isNumeric(a) && isNumeric(b) ? [Number(a), Number(b)] : [a, b];
  if (!((typeof x === "number" && typeof y === "number") || (typeof x === "string" && typeof y === "string" && x && y))) return false;
  return operator === ">" ? x > y : operator === ">=" ? x >= y : operator === "<" ? x < y : x <= y;
}

/** Works out a parsed condition. `lookup` turns a reference into data, or null when there is none. */
export function evaluate(expression: Expression, lookup: (reference: Reference) => Json): boolean {
  const valueOf = (e: Expression): Json => (e.kind === "value" ? e.value : e.kind === "reference" ? lookup(e.reference) : evaluate(e, lookup));
  switch (expression.kind) {
    case "not": return !evaluate(expression.of, lookup);
    case "and": return evaluate(expression.left, lookup) && evaluate(expression.right, lookup);
    case "or": return evaluate(expression.left, lookup) || evaluate(expression.right, lookup);
    case "compare": return compare(expression.operator, valueOf(expression.left), valueOf(expression.right));
    default: return Boolean(valueOf(expression));
  }
}
