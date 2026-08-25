import { IndexedRecord } from "./validate.js";

export interface SearchFilters {
  platform?: string;
  version?: string;
  family?: string;
  kind?: "op" | "work";
}

export interface SearchHit {
  record: IndexedRecord;
  score: number;
}

const K1 = 1.2;
const B = 0.75;

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "is",
  "are",
  "be",
  "how",
  "do",
  "does",
  "what",
  "when",
  "which",
  "that",
  "this",
  "it",
  "its",
  "as",
  "at",
  "by",
  "from",
  "into",
  "can",
  "i",
  "my",
  "we",
  "our",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

export class KbIndex {
  private docs: IndexedRecord[] = [];
  private docTokens: Map<string, number>[] = [];
  private docLen: number[] = [];
  private df = new Map<string, number>();
  private avgLen = 0;

  constructor(records: IndexedRecord[]) {
    this.docs = records;
    for (const rec of records) {
      const tokens = tokenize(
        `${rec.id} ${rec.qualifiedId} ${rec.qualifiedId} ${rec.title ?? ""} ${rec.text}`
      );
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      this.docTokens.push(tf);
      this.docLen.push(tokens.length);
      for (const term of tf.keys()) this.df.set(term, (this.df.get(term) ?? 0) + 1);
    }
    const total = this.docLen.reduce((a, b) => a + b, 0);
    this.avgLen = this.docLen.length > 0 ? total / this.docLen.length : 0;
  }

  get size(): number {
    return this.docs.length;
  }

  private matchesFilters(rec: IndexedRecord, f: SearchFilters): boolean {
    if (f.kind && rec.kind !== f.kind) return false;
    if (f.platform && rec.platform?.toLowerCase() !== f.platform.toLowerCase()) return false;
    if (f.version && rec.platformVersion?.toLowerCase() !== f.version.toLowerCase()) return false;
    if (f.family) {
      const fam = f.family.toUpperCase().replace(/^OP-/, "").replace(/-$/, "");
      if (!fam || rec.family !== fam) return false;
    }
    return true;
  }

  search(query: string, filters: SearchFilters = {}, limit = 10): SearchHit[] {
    const terms = tokenize(query);
    const n = this.docs.length;
    const hits: SearchHit[] = [];
    const slugTokens = new Set(terms);
    for (let i = 0; i < n; i++) {
      const rec = this.docs[i];
      if (!this.matchesFilters(rec, filters)) continue;
      if (terms.length === 0) {
        hits.push({ record: rec, score: 0 });
        continue;
      }
      const tf = this.docTokens[i];
      const dl = this.docLen[i] || 1;
      let score = 0;
      for (const term of terms) {
        const freq = tf.get(term) ?? 0;
        if (freq === 0) continue;
        const dfTerm = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (n - dfTerm + 0.5) / (dfTerm + 0.5));
        const tfNorm = (freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (dl / (this.avgLen || 1))));
        score += idf * tfNorm;
      }
      if (score > 0 && this.slugMatches(rec, slugTokens)) {
        score *= 1.5;
      }
      if (score > 0) hits.push({ record: rec, score });
    }
    hits.sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));
    return hits.slice(0, limit);
  }

  private slugMatches(rec: IndexedRecord, queryTokens: Set<string>): boolean {
    const slug = rec.qualifiedId.split("/").pop() ?? "";
    const slugTerms = tokenize(slug);
    if (slugTerms.length === 0) return false;
    return slugTerms.every((t) => queryTokens.has(t));
  }
}
