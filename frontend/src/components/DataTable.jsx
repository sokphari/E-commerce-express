import { ChevronLeft, ChevronRight } from "lucide-react";

export default function DataTable({ columns, rows = [], rowKey = "id", loading, emptyMessage = "No records found.", pagination, onPageChange }) {
  if (loading) return <div className="admin-table-loading" role="status" aria-label="Loading results">{Array.from({ length: 5 }).map((_, i) => <span key={i} className="skeleton" />)}</div>;
  if (!rows.length) return <div className="admin-table-empty">{emptyMessage}</div>;
  const totalRecords = pagination?.totalItems ?? pagination?.total ?? rows.length;
  return <>
    <div className="admin-table-wrap"><table className="admin-data-table"><thead><tr>{columns.map((column) => <th scope="col" key={column.key}>{column.header}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={row[rowKey] || i}>{columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>)}</tr>)}</tbody></table></div>
    {pagination && onPageChange ? <nav className="admin-pagination" aria-label="Table pages"><span>Page {pagination.page} of {pagination.totalPages} · {totalRecords} records</span><div><button type="button" onClick={() => onPageChange(pagination.page - 1)} disabled={pagination.page <= 1} aria-label="Previous page"><ChevronLeft size={17}/></button><button type="button" onClick={() => onPageChange(pagination.page + 1)} disabled={pagination.page >= pagination.totalPages} aria-label="Next page"><ChevronRight size={17}/></button></div></nav> : null}
  </>;
}
