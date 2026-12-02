import { safeUrl, shortUrl } from '../lib/format';

interface Props {
  rows: any[];
  columns?: string[];
  onOpen?: (title: string, value: unknown, meta?: string) => void;
  formatCell?: (column: string, value: unknown, row: Record<string, any>) => string;
  empty?: string;
}

export default function DataTable({ rows, columns, onOpen, formatCell, empty = 'No rows available.' }: Props) {
  if (!rows?.length) return <p className="muted">{empty}</p>;
  const cols = columns ?? Object.keys(rows[0]);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{cols.map((column) => <th key={column}>{column.replace(/_/g, ' ')}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {cols.map((column) => {
                const value = row?.[column];
                const isUrl = column.toLowerCase().includes('url') ? safeUrl(value) : null;
                const isLong = typeof value === 'string' && value.length > 90;
                const isObject = value !== null && typeof value === 'object';
                return (
                  <td key={column}>
                    {isUrl ? (
                      <a className="url-preview" href={isUrl} target="_blank" rel="noreferrer" title={isUrl}>
                        {shortUrl(isUrl)} ↗
                      </a>
                    ) : isLong || isObject ? (
                      <button
                        className="cell-preview"
                        onClick={() => onOpen?.(column.replace(/_/g, ' '), value, `Row ${index + 1}`)}
                        disabled={!onOpen}
                      >
                        {typeof value === 'string' ? `${value.slice(0, 70)}…` : 'View details'}
                      </button>
                    ) : (
                      formatCell ? formatCell(column, value, row) : String(value ?? '—')
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
