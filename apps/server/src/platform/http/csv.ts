import { StreamableFile } from '@nestjs/common';

/**
 * Valor de célula CSV (RFC 4180) protegido contra injeção de fórmula: texto que começa com
 * = + - @ tabulação ou CR ganha um apóstrofo, para planilhas não executarem como fórmula.
 * Números de verdade não são alterados (um -3 continua número).
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Arquivo CSV para download. O BOM faz o Excel abrir acentos corretamente. */
export function csvFile(filename: string, header: string[], rows: unknown[][]): StreamableFile {
  const body = Buffer.from('﻿' + toCsv(header, rows), 'utf8');
  return new StreamableFile(body, {
    type: 'text/csv; charset=utf-8',
    disposition: `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    length: body.length,
  });
}
