'use client';

import {
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CircleStackIcon,
  ComputerDesktopIcon,
  CpuChipIcon,
  DocumentTextIcon,
  MagnifyingGlassIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { ChangeEvent, DragEvent, useMemo, useRef, useState } from 'react';
import {
  AssetField,
  AssetRecord,
  EditableAssetField,
  EXPORT_FIELDS,
  parseAssetFile,
} from '@/app/lib/asset-import';

type ExportFormat = 'csv' | 'json';

function escapeCsv(value: string): string {
  const safeValue = /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

function normalizeIdentifier(value: string): string {
  return value.trim().toUpperCase();
}

function isDuplicateAsset(candidate: AssetRecord, existing: AssetRecord[]): boolean {
  const serialNumber = normalizeIdentifier(candidate.serialNumber);
  const assetTag = normalizeIdentifier(candidate.assetTag);
  return existing.some((asset) => {
    const existingSerialNumber = normalizeIdentifier(asset.serialNumber);
    if (serialNumber && existingSerialNumber) {
      return serialNumber === existingSerialNumber;
    }

    return assetTag !== '' && assetTag === normalizeIdentifier(asset.assetTag);
  });
}

function downloadFile(name: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Page() {
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'review' | string>('all');
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const importSequence = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const needsReview = assets.filter((asset) => asset.confidence < 90).length;
  const filteredAssets = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return assets.filter((asset) => {
      const matchesQuery =
        !normalizedQuery ||
        [asset.assetType, asset.manufacturer, asset.model, asset.serialNumber, asset.assetTag]
          .some((value) => value.toLowerCase().includes(normalizedQuery));
      const matchesFilter =
        filter === 'all' ||
        (filter === 'review' ? asset.confidence < 90 : asset.assetType === filter);
      return matchesQuery && matchesFilter;
    });
  }, [assets, filter, query]);
  const typeCounts = useMemo(
    () => assets.reduce<Record<string, number>>((counts, asset) => {
      counts[asset.assetType] = (counts[asset.assetType] ?? 0) + 1;
      return counts;
    }, {}),
    [assets],
  );

  async function importFiles(files: FileList | File[]) {
    if (files.length === 0) return;
    setIsImporting(true);
    setError('');
    setMessage('');
    const additions: AssetRecord[] = [];
    const failures: string[] = [];
    const batchId = `${Date.now()}-${importSequence.current++}`;

    for (const [fileIndex, file] of Array.from(files).entries()) {
      try {
        const parsed = await parseAssetFile(file);
        if (parsed.length === 0) {
          failures.push(`${file.name}: no asset rows were detected`);
        } else {
          additions.push(...parsed.map((asset, index) => ({
            ...asset,
            id: `${batchId}:${fileIndex}:${index}`,
          })));
        }
      } catch (reason) {
        failures.push(
          `${file.name}: ${reason instanceof Error ? reason.message : 'could not be read'}`,
        );
      }
    }

    const importedAssets: AssetRecord[] = [];
    let skippedDuplicates = 0;
    const knownAssets = [...assets];
    for (const asset of additions) {
      if (isDuplicateAsset(asset, knownAssets)) {
        skippedDuplicates += 1;
      } else {
        importedAssets.push(asset);
        knownAssets.push(asset);
      }
    }

    if (importedAssets.length > 0) {
      setAssets((current) => [...current, ...importedAssets]);
    }
    if (importedAssets.length > 0 || skippedDuplicates > 0) {
      const addedLabel = `${importedAssets.length} ${importedAssets.length === 1 ? 'asset' : 'assets'}`;
      const skippedLabel = `${skippedDuplicates} ${skippedDuplicates === 1 ? 'duplicate' : 'duplicates'}`;
      setMessage(
        skippedDuplicates > 0
          ? `Added ${addedLabel}; skipped ${skippedLabel}.`
          : `Added ${addedLabel}.`,
      );
    }
    if (failures.length > 0) setError(failures.join(' · '));
    setIsImporting(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void importFiles(event.target.files);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    void importFiles(event.dataTransfer.files);
  }

  function updateAsset(id: string, field: EditableAssetField, value: string) {
    setAssets((current) =>
      current.map((asset) => (asset.id === id ? { ...asset, [field]: value } : asset)),
    );
  }

  function exportAssets(format: ExportFormat) {
    if (format === 'json') {
      const output = assets.map((asset) =>
        Object.fromEntries(EXPORT_FIELDS.map(({ key, label }) => [label, asset[key]])),
      );
      downloadFile('asset-inventory.json', JSON.stringify(output, null, 2), 'application/json');
      return;
    }
    const header = EXPORT_FIELDS.map(({ label }) => escapeCsv(label)).join(',');
    const rows = assets.map((asset) =>
      EXPORT_FIELDS.map(({ key }) => escapeCsv(asset[key])).join(','),
    );
    downloadFile('asset-inventory.csv', `\uFEFF${[header, ...rows].join('\r\n')}`, 'text/csv;charset=utf-8');
  }

  const columns: { key: EditableAssetField; label: string; width: string }[] = [
    { key: 'assetType', label: 'TYPE', width: '110px' },
    { key: 'manufacturer', label: 'MANUFACTURER', width: '120px' },
    { key: 'model', label: 'MODEL', width: '200px' },
    { key: 'serialNumber', label: 'SERIAL NUMBER', width: '150px' },
    { key: 'assetTag', label: 'ASSET TAG', width: '140px' },
    { key: 'cpu', label: 'PROCESSOR', width: '200px' },
    { key: 'ram', label: 'RAM', width: '90px' },
    { key: 'storage', label: 'STORAGE', width: '150px' },
    { key: 'screenSize', label: 'DISPLAY', width: '90px' },
    { key: 'assignedTo', label: 'ASSIGNED TO', width: '160px' },
    { key: 'location', label: 'LOCATION', width: '130px' },
  ];

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Assetly home">
          <span className="brand-mark"><CircleStackIcon aria-hidden="true" /></span>
          <span>assetly<span className="brand-period">.</span></span>
        </a>

        <div className="sidebar-section-label">WORKSPACE</div>
        <button className="nav-item nav-item-active" type="button">
          <ComputerDesktopIcon aria-hidden="true" />
          <span>Asset inventory</span>
          {assets.length > 0 && <span className="nav-count">{assets.length}</span>}
        </button>

        <div className="sidebar-bottom">
          <div className="privacy-card">
            <ShieldCheckIcon aria-hidden="true" />
            <div>
              <strong>Your data stays yours</strong>
              <span>Files are processed in your browser and never uploaded.</span>
            </div>
          </div>
          <div className="sidebar-foot">
            <span className="avatar">IT</span>
            <span className="profile-copy"><strong>IT Workspace</strong><small>Asset administrator</small></span>
            <ChevronDownIcon className="profile-chevron" aria-hidden="true" />
          </div>
        </div>
      </aside>

      <section className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><span className="breadcrumb-divider">/</span><strong>Asset inventory</strong></div>
          <div className="topbar-right">
            <span className="privacy-pill"><span /> Local processing</span>
            <span className="avatar avatar-small">IT</span>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><SparklesIcon aria-hidden="true" /> ASSET INTELLIGENCE</div>
              <h1>Your asset inventory</h1>
              <p>Bring your spreadsheets. We&apos;ll make sense of the mess.</p>
            </div>
          </div>

          <section
            className={`upload-card${isDragging ? ' upload-card-dragging' : ''}`}
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
            }}
            onDrop={onDrop}
          >
            <div className="upload-icon"><ArrowUpTrayIcon aria-hidden="true" /></div>
            <div className="upload-copy">
              <h2>Drop your spreadsheet here</h2>
              <p>We&apos;ll find the headers, tidy up the specs, and organize each asset for you.</p>
            </div>
            <button type="button" className="button button-primary" onClick={() => inputRef.current?.click()} disabled={isImporting}>
              {isImporting ? <span className="spinner" /> : <ArrowUpTrayIcon aria-hidden="true" />}
              {isImporting ? 'Reading file…' : 'Choose a file'}
            </button>
            <span className="file-hint">XLSX or CSV <span>|</span> any layout <span>|</span> processed locally</span>
            <input ref={inputRef} className="visually-hidden" type="file" accept=".xlsx,.csv" multiple onChange={onFileChange} />
          </section>

          {(error || message) && (
            <div className={error ? 'notice notice-error' : 'notice notice-success'} role={error ? 'alert' : 'status'}>
              {error ? <XMarkIcon aria-hidden="true" /> : <CheckCircleIcon aria-hidden="true" />}
              <span>{error || message}</span>
              <button type="button" aria-label="Dismiss message" onClick={() => { setError(''); setMessage(''); }}>
                <XMarkIcon aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="section-title-row">
            <div>
              <h2>Inventory overview</h2>
              <p>A clear view of everything found in your files.</p>
            </div>
            {assets.length > 0 && <span className="last-updated">Updated just now</span>}
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <span className="stat-icon stat-icon-blue"><ComputerDesktopIcon aria-hidden="true" /></span>
              <div><span className="stat-label">TOTAL ASSETS</span><strong>{assets.length}</strong><small>{assets.length ? 'Across all imported sheets' : 'Import a file to get started'}</small></div>
              <span className="stat-decoration">01</span>
            </div>
            <div className="stat-card">
              <span className="stat-icon stat-icon-green"><CheckCircleIcon aria-hidden="true" /></span>
              <div><span className="stat-label">READY TO EXPORT</span><strong>{assets.length - needsReview}</strong><small>{assets.length ? 'High-confidence matches' : 'Nothing to review yet'}</small></div>
              <span className="stat-decoration">02</span>
            </div>
            <div className="stat-card">
              <span className="stat-icon stat-icon-amber"><CpuChipIcon aria-hidden="true" /></span>
              <div><span className="stat-label">NEEDS A LOOK</span><strong>{needsReview}</strong><small>{assets.length ? 'Check lower-confidence rows' : 'All clear'}</small></div>
              <span className="stat-decoration">03</span>
            </div>
          </div>

          <section className="inventory-section">
            <div className="inventory-toolbar">
              <div>
                <h2>Extracted assets <span className="result-count">{assets.length}</span></h2>
                <p>Click any value to make a correction before exporting.</p>
              </div>
              <div className="table-actions">
                <label className="search-box">
                  <MagnifyingGlassIcon aria-hidden="true" />
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search assets…" aria-label="Search assets" />
                  {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><XMarkIcon aria-hidden="true" /></button>}
                </label>
                <button type="button" className="button button-secondary add-button" onClick={() => inputRef.current?.click()} disabled={isImporting}>
                  <ArrowUpTrayIcon aria-hidden="true" /> Add file
                </button>
                <div className="export-menu">
                  <button
                    type="button"
                    className="button button-primary download-button"
                    disabled={assets.length === 0}
                    aria-haspopup="menu"
                    aria-expanded={isExportOpen}
                    onClick={() => setIsExportOpen((open) => !open)}
                  >
                    <ArrowDownTrayIcon aria-hidden="true" />
                    Download
                    <ChevronDownIcon className="button-chevron" aria-hidden="true" />
                  </button>
                  <div className={`export-options${isExportOpen ? ' export-options-open' : ''}`} role="menu" aria-label="Download format">
                    <button type="button" role="menuitem" onClick={() => { exportAssets('csv'); setIsExportOpen(false); }}>Download CSV</button>
                    <button type="button" role="menuitem" onClick={() => { exportAssets('json'); setIsExportOpen(false); }}>Download JSON</button>
                  </div>
                </div>
              </div>
            </div>

            {assets.length > 0 && (
              <div className="filter-row">
                <button className={`filter-chip${filter === 'all' ? ' filter-chip-active' : ''}`} onClick={() => setFilter('all')} type="button">All assets <span>{assets.length}</span></button>
                <button className={`filter-chip${filter === 'review' ? ' filter-chip-active' : ''}`} onClick={() => setFilter('review')} type="button">Needs review <span>{needsReview}</span></button>
                {Object.entries(typeCounts).map(([type, count]) => (
                  <button key={type} className={`filter-chip${filter === type ? ' filter-chip-active' : ''}`} onClick={() => setFilter(type)} type="button">{type} <span>{count}</span></button>
                ))}
              </div>
            )}

            {assets.length === 0 ? (
              <div className="empty-state">
                <div className="empty-illustration">
                  <div className="empty-sheet"><DocumentTextIcon aria-hidden="true" /></div>
                  <span className="empty-sparkle sparkle-one">*</span>
                  <span className="empty-sparkle sparkle-two">*</span>
                </div>
                <h3>Your inventory starts here</h3>
                <p>Upload an asset list and we&apos;ll sort out the columns, even when every spreadsheet is different.</p>
                <span className="empty-footnote">Supports spreadsheets with multiple sheets and headers on any row</span>
              </div>
            ) : filteredAssets.length === 0 ? (
              <div className="no-results">
                <MagnifyingGlassIcon aria-hidden="true" />
                <strong>No assets match this view</strong>
                <span>Try changing your search or filter.</span>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="asset-table">
                  <thead>
                    <tr>
                      {columns.map((column) => <th key={column.key} style={{ minWidth: column.width }}>{column.label}</th>)}
                      <th className="confidence-column">MATCH</th>
                      <th className="source-column">SOURCE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAssets.map((asset) => (
                      <tr key={asset.id}>
                        {columns.map((column) => (
                          <td key={column.key}>
                            <input
                              className={`cell-input${asset[column.key] ? '' : ' cell-input-empty'}`}
                              value={asset[column.key]}
                              onChange={(event) => updateAsset(asset.id, column.key, event.target.value)}
                              placeholder="—"
                              aria-label={`${column.label} for ${asset.model || asset.assetTag || 'asset'}`}
                            />
                          </td>
                        ))}
                        <td className="confidence-column">
                          <span className={`confidence-badge${asset.confidence >= 90 ? ' confidence-good' : ' confidence-review'}`}>
                            <span />{asset.confidence >= 90 ? 'Strong' : 'Review'} · {asset.confidence}%
                          </span>
                        </td>
                        <td className="source-column"><span className="source-file" title={`${asset.sourceFile} · ${asset.sourceSheet} · row ${asset.sourceRow}`}>{asset.sourceFile}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {assets.length > 0 && (
              <div className="table-footer">
                <span>Showing <strong>{filteredAssets.length}</strong> of <strong>{assets.length}</strong> assets</span>
                <span><ShieldCheckIcon aria-hidden="true" /> Your files never leave this device</span>
              </div>
            )}
          </section>
          <footer className="page-footer">
            <span>Assetly <span>|</span> Make asset data make sense.</span>
            <span><ShieldCheckIcon aria-hidden="true" /> Private by design</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
