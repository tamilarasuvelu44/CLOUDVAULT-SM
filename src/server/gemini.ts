import { GoogleGenAI } from '@google/genai';

const MODEL = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('AI features are unavailable right now because the Gemini API key is not configured.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface DocumentAnalysisResult {
  summary: string;
  category: string;
  keywords: string[];
  keyFacts: string[];
  extractedTextSnippet: string;
}

export async function analyzeFileWithGemini(params: {
  filename: string;
  mimeType: string;
  ext: string;
  extractedText: string;
  binaryBuffer?: Buffer;
}): Promise<DocumentAnalysisResult> {
  const ai = getAiClient();

  const promptText = `Analyze this user file for CLOUDVAULT SM intelligent document indexing.
Filename: ${params.filename}
MIME Type: ${params.mimeType}

Return a concise JSON object with:
- summary: 2-4 clear sentences summarizing the document's contents and purpose.
- category: One short category label (e.g., Certificate, Invoice, Resume, Academic Notes, Source Code, Contract, Report, Research Paper, Project Media, Spreadsheet Data, Presentation, Personal Archive).
- keywords: 5 to 10 relevant search keywords (lowercase words or short phrases).
- keyFacts: Up to 5 concrete extracted facts (dates, totals, names, course codes, IDs, key metrics, or visual elements).
- extractedTextSnippet: A clean plain-text excerpt of the core readable text (max 3000 chars). If it is an image, describe visible text and subjects cleanly.`;

  const inputBlocks: Array<Record<string, unknown>> = [];

  if (params.extractedText.trim().length > 0) {
    inputBlocks.push({
      type: 'text',
      text: `${promptText}\n\nFile Content:\n${params.extractedText.slice(0, 35000)}`,
    });
  } else if (
    params.binaryBuffer &&
    params.binaryBuffer.byteLength > 0 &&
    params.binaryBuffer.byteLength <= 7 * 1024 * 1024 &&
    (params.mimeType.startsWith('image/') && !params.mimeType.includes('svg'))
  ) {
    inputBlocks.push({
      type: 'image',
      mime_type: params.mimeType,
      data: params.binaryBuffer.toString('base64'),
    });
    inputBlocks.push({ type: 'text', text: promptText });
  } else if (
    params.binaryBuffer &&
    params.binaryBuffer.byteLength > 0 &&
    params.binaryBuffer.byteLength <= 7 * 1024 * 1024 &&
    (params.mimeType === 'application/pdf' || params.ext === 'pdf')
  ) {
    inputBlocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: params.binaryBuffer.toString('base64'),
    });
    inputBlocks.push({ type: 'text', text: promptText });
  } else {
    inputBlocks.push({
      type: 'text',
      text: `${promptText}\n\nNote: Raw binary text could not be extracted for this format. Infer a careful metadata-based summary only from the filename and MIME type, and note that clearly.`,
    });
  }

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: inputBlocks as never,
    system_instruction:
      'You are CLOUDVAULT SM Document Intelligence. Produce factual, strictly grounded structured metadata without fabricating facts not present in the file.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          category: { type: 'string' },
          keywords: { type: 'array', items: { type: 'string' } },
          keyFacts: { type: 'array', items: { type: 'string' } },
          extractedTextSnippet: { type: 'string' },
        },
        required: ['summary', 'category', 'keywords', 'keyFacts', 'extractedTextSnippet'],
      },
    },
  });

  const raw = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(raw) as Partial<DocumentAnalysisResult>;
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary : 'Summary unavailable.',
    category: typeof parsed.category === 'string' ? parsed.category : 'Document',
    keywords: Array.isArray(parsed.keywords)
      ? parsed.keywords.filter((k): k is string => typeof k === 'string').slice(0, 12)
      : [],
    keyFacts: Array.isArray(parsed.keyFacts)
      ? parsed.keyFacts.filter((f): f is string => typeof f === 'string').slice(0, 6)
      : [],
    extractedTextSnippet:
      typeof parsed.extractedTextSnippet === 'string'
        ? parsed.extractedTextSnippet.slice(0, 8000)
        : '',
  };
}

export interface SearchableFileDoc {
  id: number;
  originalName: string;
  extension: string;
  category: string;
  aiCategory: string | null;
  aiSummary: string | null;
  aiKeywords: string | null;
  extractedText: string | null;
  sizeBytes: number;
  createdAt: string;
  folderName: string | null;
}

export interface SmartSearchMatch {
  fileId: number;
  relevance: 'High' | 'Medium' | 'Low';
  score: number;
  reason: string;
}

export async function smartSearchWithGemini(
  query: string,
  catalog: SearchableFileDoc[],
): Promise<{ interpretation: string; matches: SmartSearchMatch[] }> {
  if (catalog.length === 0) {
    return { interpretation: 'Your vault has no files to search yet.', matches: [] };
  }

  const ai = getAiClient();
  const compactCatalog = catalog.slice(0, 80).map((f) => ({
    id: f.id,
    name: f.originalName,
    ext: f.extension,
    category: f.aiCategory || f.category,
    folder: f.folderName || 'Root',
    uploaded: f.createdAt.slice(0, 10),
    sizeBytes: f.sizeBytes,
    summary: (f.aiSummary || '').slice(0, 260),
    keywords: (f.aiKeywords || '').slice(0, 200),
    excerpt: (f.extractedText || '').slice(0, 320),
  }));

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `User natural language search query: "${query}"

Current date: ${new Date().toISOString().slice(0, 10)}

Authorized user files catalog (JSON):
${JSON.stringify(compactCatalog)}

Rank ONLY files that genuinely match the user's query (semantic meaning, topic, date range, file type, filename, or excerpt). Do not include unrelated files. Sort descending by score (0-100). Provide a clear 1-sentence reason for each match.`,
    system_instruction:
      'You are CLOUDVAULT SM Semantic Search. Return strict JSON matching only authorized file IDs from the provided catalog.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          interpretation: { type: 'string' },
          matches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                fileId: { type: 'integer' },
                score: { type: 'integer' },
                relevance: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['fileId', 'score', 'relevance', 'reason'],
            },
          },
        },
        required: ['interpretation', 'matches'],
      },
    },
  });

  const validIds = new Set(catalog.map((f) => f.id));
  const raw = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(raw) as {
    interpretation?: string;
    matches?: Array<{ fileId: number; score: number; relevance: string; reason: string }>;
  };

  const matches: SmartSearchMatch[] = (parsed.matches || [])
    .filter((m) => validIds.has(m.fileId) && m.score >= 25)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map((m) => ({
      fileId: m.fileId,
      score: Math.min(100, Math.max(0, m.score)),
      relevance: m.score >= 75 ? 'High' : m.score >= 50 ? 'Medium' : 'Low',
      reason: m.reason || 'Matched query relevance.',
    }));

  return {
    interpretation: parsed.interpretation || `Showing matches for "${query}".`,
    matches,
  };
}

export async function askFileQuestionWithGemini(params: {
  question: string;
  filename: string;
  mimeType: string;
  ext: string;
  extractedText: string;
  aiSummary: string | null;
  binaryBuffer?: Buffer;
}): Promise<string> {
  const ai = getAiClient();
  const blocks: Array<Record<string, unknown>> = [];

  if (
    params.binaryBuffer &&
    params.binaryBuffer.byteLength > 0 &&
    params.binaryBuffer.byteLength <= 7 * 1024 * 1024 &&
    params.mimeType === 'application/pdf'
  ) {
    blocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: params.binaryBuffer.toString('base64'),
    });
  } else if (
    params.binaryBuffer &&
    params.binaryBuffer.byteLength > 0 &&
    params.binaryBuffer.byteLength <= 7 * 1024 * 1024 &&
    params.mimeType.startsWith('image/') &&
    !params.mimeType.includes('svg')
  ) {
    blocks.push({
      type: 'image',
      mime_type: params.mimeType,
      data: params.binaryBuffer.toString('base64'),
    });
  }

  blocks.push({
    type: 'text',
    text: `Answer the user's question based ONLY on the file "${params.filename}".
${params.aiSummary ? `Existing Summary: ${params.aiSummary}\n` : ''}
${params.extractedText ? `Extracted Text:\n${params.extractedText.slice(0, 35000)}\n` : ''}
Question: ${params.question}

If the file does not contain the answer, clearly say so rather than guessing.`,
  });

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: blocks as never,
    system_instruction:
      'You are CLOUDVAULT SM Document Q&A. Be clear, direct, concise, and strictly grounded in the provided file.',
    store: false,
  });

  return interaction.output_text?.trim() || 'I could not generate an answer for that file.';
}

export async function vaultAssistantChatWithGemini(params: {
  userMessage: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  storageContext: {
    usedBytes: number;
    quotaBytes: number;
    totalFiles: number;
    totalFolders: number;
    trashedFiles: number;
    sharedByMeCount: number;
  };
  filesCatalog: SearchableFileDoc[];
}): Promise<{ reply: string; referencedFileIds: number[] }> {
  const ai = getAiClient();

  const compactFiles = params.filesCatalog.slice(0, 80).map((f) => ({
    id: f.id,
    name: f.originalName,
    ext: f.extension,
    category: f.aiCategory || f.category,
    folder: f.folderName || 'Root',
    sizeBytes: f.sizeBytes,
    uploaded: f.createdAt.slice(0, 10),
    summary: (f.aiSummary || '').slice(0, 220),
    keywords: (f.aiKeywords || '').slice(0, 160),
    excerpt: (f.extractedText || '').slice(0, 240),
  }));

  const historyText = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
    .join('\n');

  const formatBytes = (b: number) => {
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Vault Context (strictly scoped to the authenticated user):
- Storage Used: ${formatBytes(params.storageContext.usedBytes)} of ${formatBytes(params.storageContext.quotaBytes)} (${((params.storageContext.usedBytes / Math.max(1, params.storageContext.quotaBytes)) * 100).toFixed(1)}%)
- Active Files: ${params.storageContext.totalFiles}
- Folders: ${params.storageContext.totalFolders}
- Trashed Files: ${params.storageContext.trashedFiles}
- Active Shares Created: ${params.storageContext.sharedByMeCount}

Authorized Files Catalog:
${JSON.stringify(compactFiles)}

Recent Conversation:
${historyText || '(none)'}

User Question: ${params.userMessage}

Respond clearly and concisely in plain helpful prose (no markdown heading walls). Return referencedFileIds containing the numeric IDs of any specific files you mention or recommend from the catalog.`,
    system_instruction:
      'You are the CLOUDVAULT SM Assistant. Help the user find files, summarize documents they have indexed, understand storage usage, and organize folders. Only reference facts and files present in the provided vault context.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          referencedFileIds: { type: 'array', items: { type: 'integer' } },
        },
        required: ['reply', 'referencedFileIds'],
      },
    },
  });

  const validIds = new Set(params.filesCatalog.map((f) => f.id));
  const raw = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(raw) as { reply?: string; referencedFileIds?: number[] };
  return {
    reply: typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim()
      : 'I could not formulate a response just now.',
    referencedFileIds: Array.isArray(parsed.referencedFileIds)
      ? Array.from(new Set(parsed.referencedFileIds.filter((id) => validIds.has(id))))
      : [],
  };
}
