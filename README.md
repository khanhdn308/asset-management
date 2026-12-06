# Assetly

Assetly is a browser-based asset inventory tool. Import a spreadsheet of devices, review and correct the extracted details, then export the inventory as CSV or JSON. Files are processed in the browser and are not uploaded to a server.

## Features

- Import `.csv` and `.xlsx` files, including workbooks with multiple sheets.
- Map varied spreadsheet headings to common asset fields.
- Infer device details from descriptions and specifications when fields are missing.
- Review match confidence, search and filter the inventory, and edit displayed fields.
- Export the inventory as `asset-inventory.csv` or `asset-inventory.json`.

## How asset identification works

The importer in `app/lib/asset-import.ts` uses header matching and text-based heuristics; it does not use a trained model or external service.

1. **Read the spreadsheet.** CSV files are parsed using a delimiter inferred from the first line (comma, semicolon, tab, or pipe), with quoted cells supported. XLSX workbooks are read sheet by sheet.
2. **Find and map headings.** Headings are normalized (for example, punctuation and spacing are standardized) and compared with known aliases. For example, “brand” can map to manufacturer and “service tag” to serial number. A row is treated as a header when it contains at least two distinct recognized fields. If no header is found, the importer still tries to infer details from row text.
3. **Build an asset from each row.** Blank rows and common summary rows are skipped. Recognized columns are used directly; otherwise, the importer looks through the description and row text for known manufacturer names, device-type terms, CPU patterns, memory and storage capacities, screen sizes, and serial-number patterns.
4. **Normalize and filter values.** Placeholder values such as “N/A,” “unknown,” and “none” become empty. Device types and capacity units are standardized where recognized; for example, RAM values like “16 gig” and “16384 MB” normalize to “16 GB.” Rows are kept when they have a model, serial number, asset tag, or a recognized asset type.
5. **Calculate match confidence.** For populated core fields, directly mapped values count as 96% and inferred values as 78%; the displayed score is their average. Scores below 90% are marked for review. This is a heuristic indicator, not a guarantee that the extracted values are correct.

The importer preserves the source file, sheet, and row on each record for traceability. It skips duplicates with matching serial numbers, falling back to asset tags when either asset has no serial number; matching ignores letter case and surrounding whitespace. Inferred values can be incomplete or incorrect, so review the results before exporting.

## Potential improvements 

1. **Robust inference** Use database search or LLM to assist users when importing to identify assets
2. **Save data to backend** Manage assets in backend


## Run locally

Requires Node.js and pnpm.

```bash
pnpm install
pnpm dev
```

Open the local URL printed by Next.js. To create and run a production build:

```bash
pnpm build
pnpm start
```