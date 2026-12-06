import {
  isValidCombination,
  sortNumbers,
} from '../../common/utils/combination.util';

export type ImportFormat = 'json' | 'csv' | 'auto';

export interface ParsedContest {
  contestNumber: number;
  drawDate: Date;
  numbers: number[];
}

export interface ParseImportResult {
  records: ParsedContest[];
  duplicates: number;
  errors: string[];
}

const CONTEST_KEYS = [
  'contestNumber',
  'concurso',
  'numero',
  'numeroConcurso',
  'numero_concurso',
  'concursoNumero',
  'concurso_numero',
];

const DATE_KEYS = [
  'drawDate',
  'data',
  'dataApuracao',
  'dataSorteio',
  'data_sorteio',
  'data_apuracao',
  'date',
];

const NUMBERS_KEYS = [
  'numbers',
  'dezenas',
  'listaDezenas',
  'dezenasSorteadasOrdemSorteio',
  'numeros',
  'resultado',
];

const POSITIONAL_NUMBER_KEYS = [
  ['n1', 'number1', 'numero1', 'dezena1', 'bola1'],
  ['n2', 'number2', 'numero2', 'dezena2', 'bola2'],
  ['n3', 'number3', 'numero3', 'dezena3', 'bola3'],
  ['n4', 'number4', 'numero4', 'dezena4', 'bola4'],
  ['n5', 'number5', 'numero5', 'dezena5', 'bola5'],
  ['n6', 'number6', 'numero6', 'dezena6', 'bola6'],
];

export function detectImportFormat(
  filename: string | undefined,
  mimetype: string | undefined,
  content: string,
): ImportFormat {
  const name = (filename ?? '').toLowerCase();
  if (name.endsWith('.json')) {
    return 'json';
  }
  if (name.endsWith('.csv')) {
    return 'csv';
  }

  const type = (mimetype ?? '').toLowerCase();
  if (type.includes('json')) {
    return 'json';
  }
  if (type.includes('csv')) {
    return 'csv';
  }

  const trimmed = content.trimStart();
  return trimmed.startsWith('[') || trimmed.startsWith('{') ? 'json' : 'csv';
}

export function parseImportPayload(
  content: string,
  format: ImportFormat = 'auto',
): ParseImportResult {
  const resolved =
    format === 'auto' ? detectImportFormat(undefined, undefined, content) : format;

  try {
    return resolved === 'json'
      ? parseJsonImport(content)
      : parseCsvImport(content);
  } catch (error) {
    return {
      records: [],
      duplicates: 0,
      errors: [
        `Nao foi possivel interpretar o conteudo: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
}

export function parseJsonImport(content: string): ParseImportResult {
  let json: unknown;
  try {
    json = JSON.parse(content);
  } catch (error) {
    return {
      records: [],
      duplicates: 0,
      errors: [
        `JSON invalido: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }

  const records = extractJsonRecords(json);
  if (!records) {
    return {
      records: [],
      duplicates: 0,
      errors: [
        'Formato JSON nao reconhecido. Envie um array de concursos ou um objeto com a propriedade contests.',
      ],
    };
  }

  return normalizeRecords(records);
}

export function parseCsvImport(content: string): ParseImportResult {
  const withoutBom = content.replace(/^\uFEFF/, '');
  const lines = withoutBom
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { records: [], duplicates: 0, errors: ['CSV vazio'] };
  }

  const delimiter = detectDelimiter(lines[0]);
  const rows = lines.map((line) => splitCsvLine(line, delimiter));
  const header = rows[0].map(normalizeHeader);
  const hasHeader = header.some((cell) => isKnownHeader(cell));

  const mapping = hasHeader
    ? buildHeaderMapping(header)
    : { contest: 0, date: 1, numbers: -1, numberColumns: [2, 3, 4, 5, 6, 7] };

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const raw: unknown[] = [];

  for (const row of dataRows) {
    const numbers =
      mapping.numbers >= 0
        ? row[mapping.numbers]
        : mapping.numberColumns.map((index) => row[index]);

    raw.push({
      contestNumber: row[mapping.contest],
      drawDate: row[mapping.date],
      numbers,
    });
  }

  return normalizeRecords(raw);
}

function extractJsonRecords(json: unknown): unknown[] | null {
  if (Array.isArray(json)) {
    return json;
  }

  if (json && typeof json === 'object') {
    const record = json as Record<string, unknown>;
    if (Array.isArray(record.contests)) {
      return record.contests;
    }
    if (Array.isArray(record.data)) {
      return record.data;
    }
    if (Array.isArray(record.results)) {
      return record.results;
    }
    if (
      'numero' in record ||
      'contestNumber' in record ||
      'concurso' in record
    ) {
      return [record];
    }
  }

  return null;
}

function normalizeRecords(rawRecords: readonly unknown[]): ParseImportResult {
  const records: ParsedContest[] = [];
  const errors: string[] = [];
  const seen = new Set<number>();
  let duplicates = 0;

  rawRecords.forEach((raw, index) => {
    const position = index + 1;

    if (!raw || typeof raw !== 'object') {
      errors.push(`Registro ${position}: formato invalido`);
      return;
    }

    const record = raw as Record<string, unknown>;
    const contestNumber = toPositiveInteger(pick(record, CONTEST_KEYS));
    if (contestNumber === null) {
      errors.push(`Registro ${position}: numero do concurso invalido`);
      return;
    }

    const drawDate = parseDate(pick(record, DATE_KEYS));
    if (!drawDate) {
      errors.push(
        `Concurso ${contestNumber}: data de sorteio invalida`,
      );
      return;
    }

    const numbers = extractNumbers(record);
    if (!numbers || !isValidCombination(numbers)) {
      errors.push(
        `Concurso ${contestNumber}: informe 6 dezenas distintas entre 1 e 60`,
      );
      return;
    }

    if (seen.has(contestNumber)) {
      duplicates += 1;
      return;
    }
    seen.add(contestNumber);

    records.push({
      contestNumber,
      drawDate,
      numbers: sortNumbers(numbers),
    });
  });

  return { records, duplicates, errors };
}

function pick(
  record: Record<string, unknown>,
  keys: readonly string[],
): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

function extractNumbers(record: Record<string, unknown>): number[] | null {
  const direct = pick(record, NUMBERS_KEYS);
  if (direct !== undefined) {
    return parseNumbersValue(direct);
  }

  const positional: unknown[] = [];
  for (const keys of POSITIONAL_NUMBER_KEYS) {
    positional.push(pick(record, keys));
  }

  if (positional.some((value) => value === undefined)) {
    return null;
  }

  return parseNumbersValue(positional);
}

function parseNumbersValue(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    const parsed = value.map((item) => Number(item));
    return parsed.every((item) => Number.isFinite(item)) ? parsed : null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? [value] : null;
  }

  if (typeof value === 'string') {
    const parts = value
      .trim()
      .split(/[\s,;|/-]+/)
      .filter((part) => part.length > 0);
    const parsed = parts.map((part) => Number(part));
    return parsed.every((item) => Number.isFinite(item)) ? parsed : null;
  }

  return null;
}

function toPositiveInteger(value: unknown): number | null {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim())
        : NaN;

  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }

  const text = value.trim();

  const brazilian = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T].*)?$/.exec(text);
  if (brazilian) {
    const day = Number(brazilian[1]);
    const month = Number(brazilian[2]);
    const year = Number(brazilian[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (isoDate) {
    const date = new Date(
      Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3])),
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function detectDelimiter(line: string): string {
  const commas = (line.match(/,/g) ?? []).length;
  const semicolons = (line.match(/;/g) ?? []).length;
  return semicolons > commas ? ';' : ',';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }

  cells.push(current.trim());
  return cells;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const HEADER_ALIASES = {
  contest: ['contestnumber', 'concurso', 'numero', 'numeroconcurso', 'concursonumero'],
  date: ['drawdate', 'data', 'dataapuracao', 'datasorteio', 'date'],
  numbers: [
    'numbers',
    'dezenas',
    'listadezenas',
    'dezenassorteadasordemdesorteio',
    'numeros',
    'resultado',
  ],
  positional: [
    ['n1', 'number1', 'numero1', 'dezena1', 'bola1'],
    ['n2', 'number2', 'numero2', 'dezena2', 'bola2'],
    ['n3', 'number3', 'numero3', 'dezena3', 'bola3'],
    ['n4', 'number4', 'numero4', 'dezena4', 'bola4'],
    ['n5', 'number5', 'numero5', 'dezena5', 'bola5'],
    ['n6', 'number6', 'numero6', 'dezena6', 'bola6'],
  ],
} as const;

function isKnownHeader(cell: string): boolean {
  return (
    HEADER_ALIASES.contest.includes(cell as never) ||
    HEADER_ALIASES.date.includes(cell as never) ||
    HEADER_ALIASES.numbers.includes(cell as never) ||
    HEADER_ALIASES.positional.some((aliases) =>
      aliases.includes(cell as never),
    )
  );
}

function findIndex(
  header: readonly string[],
  aliases: readonly string[],
): number {
  return header.findIndex((cell) => aliases.includes(cell));
}

function buildHeaderMapping(header: readonly string[]): {
  contest: number;
  date: number;
  numbers: number;
  numberColumns: number[];
} {
  const contest = findIndex(header, HEADER_ALIASES.contest);
  const date = findIndex(header, HEADER_ALIASES.date);
  const numbers = findIndex(header, HEADER_ALIASES.numbers);
  const numberColumns = HEADER_ALIASES.positional.map((aliases) =>
    findIndex(header, aliases),
  );

  return {
    contest: contest >= 0 ? contest : 0,
    date: date >= 0 ? date : 1,
    numbers,
    numberColumns,
  };
}
