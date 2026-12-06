import ExcelJS from 'exceljs';

export type AssetField =
  | 'assetType'
  | 'manufacturer'
  | 'model'
  | 'serialNumber'
  | 'cpu'
  | 'ram'
  | 'storage'
  | 'screenSize'
  | 'assetTag'
  | 'assignedTo'
  | 'location';

export type EditableAssetField = AssetField;

export interface AssetRecord {
  id: string;
  assetType: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  cpu: string;
  ram: string;
  storage: string;
  screenSize: string;
  assetTag: string;
  assignedTo: string;
  location: string;
  confidence: number;
  sourceFile: string;
  sourceSheet: string;
  sourceRow: number;
}

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

const DIRECT_MATCH_CONFIDENCE = 0.96;
const INFERRED_MATCH_CONFIDENCE = 0.78;

const HEADER_ALIASES: Record<AssetField | 'description' | 'specs', string[]> = {
  assetType: ['type', 'device type', 'asset type', 'category', 'equipment type', 'form factor'],
  manufacturer: ['manufacturer', 'make', 'brand', 'vendor'],
  model: ['model', 'model name', 'product model'],
  serialNumber: ['serial', 'serial no', 'serial number', 's n', 'sn', 'service tag', 'serial no.'],
  cpu: ['cpu', 'processor', 'processor model', 'chip'],
  ram: ['ram', 'memory', 'system memory', 'system ram', 'installed memory', 'physical memory'],
  storage: ['storage', 'disk', 'disk storage', 'disk size', 'hdd', 'ssd', 'hdd ssd', 'hard drive', 'drive capacity'],
  screenSize: ['screen', 'screen size', 'display', 'display size', 'monitor size'],
  assetTag: ['asset tag', 'asset id', 'inventory number', 'inventory id', 'tag number'],
  assignedTo: ['assigned to', 'user', 'owner', 'assigned user', 'employee', 'custodian'],
  location: ['location', 'site', 'office', 'room'],
  description: ['description', 'item description', 'device', 'equipment', 'product', 'item', 'machine', 'asset name', 'device name', 'asset description'],
  specs: ['cpu ram disk', 'cpu ram storage', 'specifications', 'specs', 'hardware specs', 'configuration'],
};

const MAKERS = [
  { names: ['HPE', 'Hewlett Packard Enterprise'], label: 'HPE' },
  { names: ['HP', 'Hewlett-Packard'], label: 'HP' },
  { names: ['Dell'], label: 'Dell' },
  { names: ['Lenovo'], label: 'Lenovo' },
  { names: ['Apple'], label: 'Apple' },
  { names: ['Microsoft'], label: 'Microsoft' },
  { names: ['Acer'], label: 'Acer' },
  { names: ['ASUS', 'Asus'], label: 'ASUS' },
  { names: ['Intel'], label: 'Intel' },
  { names: ['Synology'], label: 'Synology' },
  { names: ['Logitech'], label: 'Logitech' },
  { names: ['Cisco'], label: 'Cisco' },
  { names: ['Samsung'], label: 'Samsung' },
  { names: ['Toshiba'], label: 'Toshiba' },
  { names: ['Fujitsu'], label: 'Fujitsu' },
  { names: ['Supermicro'], label: 'Supermicro' },
];

const CPU_PATTERN =
  /\b(?:\d+\s*[x×]\s*)?(?:(?:Intel|AMD)\s+)?(?:(?:Core\s+)?i[3579](?:(?:\s*-\s*|\s+)(?:\d{3,5}(?:[A-Z]\d{0,2}|[A-Z]{1,3})?|\d+(?:st|nd|rd|th)\s+gen(?:eration)?))?|Xeon(?:\s+(?:Gold|Silver|Bronze|Platinum|W-\d+|E-\d+|D-\d+))?(?:\s*[- ]?\s*\d{3,5}[A-Z]{0,2})?|Ryzen(?:\s+[3579])?\s+[\w-]+|Apple\s+M\d+(?:\s+(?:Pro|Max|Ultra))?|M\d+\s+(?:Pro|Max|Ultra)|Celeron\s+[\w-]*|Pentium\s+[\w-]*)\b/i;

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[./_-]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getHeaderField(value: string): keyof typeof HEADER_ALIASES | undefined {
  const normalized = normalizeHeader(value);
  if (!normalized) return undefined;
  const simplified = normalized
    .replace(/\b(?:gb|tb|mb|ghz|mhz|inch|inches|size|capacity|total|installed|physical)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [
    keyof typeof HEADER_ALIASES,
    string[],
  ][]) {
    if (
      aliases.some((alias) => {
        const normalizedAlias = normalizeHeader(alias);
        return normalized === normalizedAlias || simplified === normalizedAlias ||
          normalized.startsWith(`${normalizedAlias} `) || simplified.startsWith(`${normalizedAlias} `);
      })
    ) return field;
  }
  if (/\b(cpu|processor)\b/.test(normalized) && /\b(ram|memory|disk|storage)\b/.test(normalized)) {
    return 'specs';
  }
  return undefined;
}

function findHeader(rows: string[][]): { index: number; fields: (keyof typeof HEADER_ALIASES | undefined)[] } | undefined {
  let best: { index: number; fields: (keyof typeof HEADER_ALIASES | undefined)[]; score: number } | undefined;

  rows.forEach((row, index) => {
    const fields = row.map(getHeaderField);
    const score = new Set(fields.filter((field) => field !== undefined)).size;
    if (score >= 2 && (!best || score > best.score)) best = { index, fields, score };
  });

  return best;
}

function useful(value: string | undefined): string {
  const normalized = value?.trim() ?? '';
  return /^(?:n\/?a|none|unknown|not applicable|[-–—])$/i.test(normalized) ? '' : normalized;
}

function titleCaseType(value: string): string {
  const text = value.trim().replace(/\s+/g, ' ');
  if (/^(?:laptop|notebook|ultrabook|chromebook)$/i.test(text)) return 'Laptop';
  if (/^(?:desktop(?: pc)?|pc|computer)$/i.test(text)) return 'Desktop';
  if (/^(?:rack )?server$/i.test(text)) return 'Server';
  if (/^mini pc$/i.test(text)) return 'Mini PC';
  if (/^workstation$/i.test(text)) return 'Workstation';
  if (/^nas$/i.test(text)) return 'NAS';
  return text.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function inferType(text: string): string {
  if (/\b(?:surface pro|tablet|ipad)\b/i.test(text)) return 'Tablet';
  if (/\b(?:laptop|notebook|ultrabook|chromebook|surface laptop|macbook|thinkpad|latitude|elitebook|probook|expertbook|xps)\b/i.test(text)) return 'Laptop';
  if (/\b(?:rack server|server|poweredge|proliant|thinksystem sr\d+|nas)\b/i.test(text)) {
    return /\bnas\b/i.test(text) ? 'NAS' : 'Server';
  }
  if (/\b(?:monitor|display)\b/i.test(text)) return 'Monitor';
  if (/\bkeyboard\b/i.test(text)) return 'Keyboard';
  if (/\bmouse\b/i.test(text)) return 'Mouse';
  if (/\bprinter\b/i.test(text)) return 'Printer';
  if (/\b(?:dock|docking station)\b/i.test(text)) return 'Dock';
  if (/\b(?:workstation|thinkstation|z2 tower|precision\s+\d+)\b/i.test(text)) return 'Workstation';
  if (/\b(?:desktop|optiplex|thinkcentre|prodesk|veriton|mac mini|imac|mini pc|nuc)\b/i.test(text)) {
    return /\b(?:mini pc|nuc)\b/i.test(text) ? 'Mini PC' : 'Desktop';
  }
  return 'Other';
}

function inferManufacturer(text: string): string {
  for (const maker of MAKERS) {
    if (maker.names.some((name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text))) {
      return maker.label;
    }
  }
  return '';
}

function cleanModel(text: string, manufacturer: string): string {
  let model = text.trim();
  if (manufacturer) {
    model = model.replace(new RegExp(`\\b${manufacturer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), '');
  }
  const cpuStart = CPU_PATTERN.exec(model)?.index ?? -1;
  const capacityStart = model.search(
    /\b\d+(?:[.,]\d+)?\s*(?:GB|TB|MB)\b|\b\d{1,2}(?:\.\d+)?\s*(?:inches?|inch|in)\b/i,
  );
  const specStart = [cpuStart, capacityStart].filter((start) => start >= 0).sort((a, b) => a - b)[0] ?? -1;
  if (specStart >= 0) model = model.slice(0, specStart);
  model = model
    .replace(/\b(?:laptop|notebook|ultrabook|chromebook|server|desktop pc|desktop|workstation|monitor|keyboard|mouse|printer|nas)\b/gi, '')
    .replace(/^[\s|,:;–—()[\]-]+|[\s|,:;–—()[\]-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return model;
}

function normalizeCapacity(value: string): string {
  const cleaned = value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\d)(GB|TB|MB)\b/gi, (_match, number: string, unit: string) => `${number} ${unit.toUpperCase()}`);
  const megabytes = cleaned.match(/^([\d,]+)\s*MB$/i);
  if (megabytes) {
    const gigabytes = Number(megabytes[1].replace(/,/g, '')) / 1024;
    if (Number.isInteger(gigabytes)) return `${gigabytes} GB`;
  }
  return cleaned;
}

function normalizeRam(value: string): string {
  const withStandardGigabytes = value.replace(
    /\b([\d,]+(?:\.\d+)?)\s*gig(?:s|abytes?)?\b/gi,
    '$1 GB',
  );
  const cleaned = normalizeCapacity(withStandardGigabytes).replace(/\s*(?:ram|memory)$/i, '').trim();
  const megabytes = cleaned.match(/^([\d,]+)\s*MB$/i);
  if (megabytes) {
    const gigabytes = Number(megabytes[1].replace(/,/g, '')) / 1024;
    if (Number.isInteger(gigabytes)) return `${gigabytes} GB`;
  }
  return cleaned;
}

function extractRam(text: string): string {
  const candidates = [...text.matchAll(/\b([\d,]+)\s*(GB|G|gig(?:s|abytes?)?|MB|TB)\s*(?:RAM|memory)?\b/gi)];
  if (candidates.length === 0) return '';

  const ramMarked = candidates.find((candidate) =>
    /\b(?:ram|memory)\b/i.test(text.slice(candidate.index, candidate.index! + candidate[0].length + 8)),
  );
  const candidate =
    ramMarked ??
    candidates.find((match) => !/\b(?:SSD|HDD|NVMe|SAS|SATA|disk|drive|storage)\b/i.test(
      text.slice(Math.max(0, match.index! - 8), match.index! + match[0].length + 12),
    )) ??
    candidates[0];
  const value = candidate[0].replace(/\s*(?:ram|memory)$/i, '');
  const normalized = value.replace(/\bG\b/i, 'GB').replace(/(\d)(GB|TB|MB)\b/gi, '$1 $2');
  return normalizeRam(normalized);
}

function extractStorage(text: string): string {
  const pattern =
    /\b(?:(\d+\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(TB|GB)\s*(SSD|HDD|NVMe|SAS|SATA|eMMC)?(?:\s*\([^)]*\))?)/gi;
  const matches = [...text.matchAll(pattern)];
  const ramValue = normalizeCapacity(extractRam(text)).toLowerCase();
  const storage = matches
    .filter((match) => {
      const start = match.index ?? 0;
      const nearby = text.slice(Math.max(0, start - 8), start + match[0].length + 12);
      const capacity = normalizeCapacity(`${match[2]} ${match[3]}`).toLowerCase();
      const isUnlabeledRam = capacity === ramValue && !match[1] && !match[4] && !/TB/i.test(match[3]);
      const multipleCapacities = matches.length > 1;
      return !isUnlabeledRam &&
        (/TB/i.test(match[3]) || Boolean(match[4]) || multipleCapacities ||
          /\b(?:storage|disk|drive|hdd|ssd)\b/i.test(nearby));
    })
    .map((match) => normalizeCapacity(match[0]));
  return [...new Set(storage)].join(', ');
}

function extractScreenSize(text: string): string {
  const match = text.match(/\b(\d{1,2}(?:\.\d)?)\s*(?:"|inches?|inch|in)/i);
  return match ? `${match[1]}"` : '';
}

function extractCpu(text: string): string {
  const match = text.match(CPU_PATTERN);
  return match?.[0].replace(/\s+/g, ' ').trim() ?? '';
}

function makeAsset(
  row: string[],
  fields: (keyof typeof HEADER_ALIASES | undefined)[] | undefined,
  fileName: string,
  sheetName: string,
  rowNumber: number,
  index: number,
): AssetRecord | undefined {
  if (row.every((value) => !value.trim())) return undefined;
  const raw = new Map<keyof typeof HEADER_ALIASES, string>();
  fields?.forEach((field, column) => {
    if (field && !raw.has(field)) raw.set(field, row[column] ?? '');
  });

  const description =
    useful(raw.get('description')) ||
    row.filter((value) => value.trim()).join(' | ');
  const fullText = [description, ...row].filter(Boolean).join(' | ');
  if (/^(?:total|subtotal|grand total|old list)\b/i.test(row.find((value) => value.trim()) ?? '')) {
    return undefined;
  }

  const rawType = useful(raw.get('assetType'));
  const rawManufacturer = useful(raw.get('manufacturer'));
  const manufacturer = rawManufacturer || inferManufacturer(fullText);
  const directModel = useful(raw.get('model'));
  const model = directModel || cleanModel(description, manufacturer);
  const rawSerial = useful(raw.get('serialNumber'));
  const serialNumber =
    rawSerial ||
    useful(fullText.match(/\b(?:serial(?: number)?|s\/n|service tag)\s*[:#-]?\s*([A-Z0-9-]{5,})/i)?.[1]);
  const rawCpu = useful(raw.get('cpu'));
  const cpu = extractCpu(rawCpu || fullText) || rawCpu;
  const rawRam = useful(raw.get('ram'));
  const ram = rawRam ? normalizeRam(rawRam) : extractRam(fullText);
  const rawStorage = useful(raw.get('storage'));
  const storage = rawStorage
    ? rawStorage.replace(/\s+/g, ' ').replace(/(\d)(GB|TB|MB)\b/gi, '$1 $2')
    : extractStorage(fullText);
  const rawScreen = useful(raw.get('screenSize'));
  const screenMatch = rawScreen?.match(/\d{1,2}(?:\.\d)?/);
  const screenSize = rawScreen
    ? screenMatch
      ? `${screenMatch[0]}"`
      : rawScreen
    : extractScreenSize(fullText);
  const assetType = rawType ? titleCaseType(rawType) : inferType(fullText);

  const values = {
    assetType,
    manufacturer,
    model,
    serialNumber,
    cpu,
    ram,
    storage,
    screenSize,
  };
  const confidenceValues = Object.entries(values)
    .filter(([, value]) => value.length > 0)
    .map(([field]) => {
      const isDirect =
        field === 'assetType' ? Boolean(rawType) :
        field === 'manufacturer' ? Boolean(rawManufacturer) :
        field === 'model' ? Boolean(directModel) :
        field === 'serialNumber' ? Boolean(rawSerial) :
        field === 'cpu' ? Boolean(rawCpu) :
        field === 'ram' ? Boolean(rawRam) :
        field === 'storage' ? Boolean(rawStorage) :
        field === 'screenSize' ? Boolean(rawScreen) : false;
      return isDirect ? DIRECT_MATCH_CONFIDENCE : INFERRED_MATCH_CONFIDENCE;
    });
  const confidence =
    confidenceValues.length === 0
      ? 25
      : Math.round((confidenceValues.reduce((sum, score) => sum + score, 0) / confidenceValues.length) * 100);

  return {
    id: `${fileName}:${sheetName}:${rowNumber}:${index}`,
    ...values,
    assetTag: useful(raw.get('assetTag')),
    assignedTo: useful(raw.get('assignedTo')),
    location: useful(raw.get('location')),
    confidence,
    sourceFile: fileName,
    sourceSheet: sheetName,
    sourceRow: rowNumber,
  };
}

function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiters = [',', ';', '\t', '|'];
  const delimiter = delimiters
    .map((character) => ({
      character,
      count: [...firstLine].filter((value) => value === character).length,
    }))
    .sort((left, right) => right.count - left.count)[0]?.character ?? ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function extractFromSheets(sheets: ParsedSheet[], fileName: string): AssetRecord[] {
  const assets: AssetRecord[] = [];
  sheets.forEach((sheet) => {
    const header = findHeader(sheet.rows);
    const start = header ? header.index + 1 : 0;
    sheet.rows.slice(start).forEach((row, offset) => {
      const asset = makeAsset(row, header?.fields, fileName, sheet.name, start + offset + 1, assets.length);
      if (asset && (asset.model || asset.serialNumber || asset.assetTag || assetTypeIsAsset(asset.assetType))) {
        assets.push(asset);
      }
    });
  });
  return assets;
}

function assetTypeIsAsset(type: string): boolean {
  return type !== 'Other';
}

export function parseCsvFile(file: File): Promise<AssetRecord[]> {
  return file.text().then((text) => extractFromSheets([{ name: 'CSV', rows: parseCsv(text) }], file.name));
}

export async function parseXlsxFile(file: File): Promise<AssetRecord[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheets: ParsedSheet[] = workbook.worksheets.map((worksheet) => {
    const rows: string[][] = Array.from({ length: worksheet.rowCount }, () => []);
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = new Array(row.cellCount).fill('');
      row.eachCell({ includeEmpty: true }, (cell) => {
        values[Number(cell.col) - 1] = cell.text.trim();
      });
      rows[row.number - 1] = values;
    });
    return { name: worksheet.name, rows };
  });
  return extractFromSheets(sheets, file.name);
}

export async function parseAssetFile(file: File): Promise<AssetRecord[]> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'csv') return parseCsvFile(file);
  if (extension === 'xlsx') return parseXlsxFile(file);
  throw new Error('Unsupported file type. Choose an .xlsx or .csv spreadsheet.');
}

export const EXPORT_FIELDS: { key: AssetField; label: string }[] = [
  { key: 'assetType', label: 'Asset type' },
  { key: 'manufacturer', label: 'Manufacturer' },
  { key: 'model', label: 'Model' },
  { key: 'serialNumber', label: 'Serial number' },
  { key: 'cpu', label: 'CPU' },
  { key: 'ram', label: 'RAM' },
  { key: 'storage', label: 'Storage' },
  { key: 'screenSize', label: 'Screen size' },
  { key: 'assetTag', label: 'Asset tag' },
  { key: 'assignedTo', label: 'Assigned to' },
  { key: 'location', label: 'Location' },
];
