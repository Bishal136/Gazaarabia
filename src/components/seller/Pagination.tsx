"use client";

import React from "react";

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;  //  make sure this line exists
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export default function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const getPaginationRange = () => {
    const maxVisible = 5;
    if (totalPages <= maxVisible) return Array.from({ length: totalPages }, (_, i) => i + 1);

    const range: (number | string)[] = [];
    const left = Math.max(2, currentPage - 1);
    const right = Math.min(totalPages - 1, currentPage + 1);

    range.push(1);
    if (left > 2) range.push("...");
    for (let i = left; i <= right; i++) range.push(i);
    if (right < totalPages - 1) range.push("...");
    range.push(totalPages);
    return range;
  };

  return (
    /* Clean responsive pagination footer aligned with Gazaarabia Seller Panel cards --antigravity */
    <div className="flex flex-col sm:flex-row justify-between items-center gap-4 px-4 sm:px-6 py-4 border-t border-gray-100 bg-gray-50/80">
      {/* Left */}
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-sm text-gray-600">
        <div className="flex items-center gap-2">
          <span className="text-xs sm:text-sm text-gray-500">Rows per page:</span>
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="no-focus-ring bg-white text-gray-800 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/20 focus:border-[var(--brand-primary)] transition"
          >
            {[5, 10, 20, 50].map((num, index) => (
              <option key={index} value={num}>
                {num}
              </option>
            ))}
          </select>
        </div>
        <span className="text-xs sm:text-sm text-gray-500 tabular-nums">
          {totalItems === 0
            ? "0 of 0"
            : `${(currentPage - 1) * pageSize + 1}–${Math.min(
              currentPage * pageSize,
              totalItems
            )} of ${totalItems}`}
        </span>
      </div>

      {/* Right */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          className={`px-3 py-1.5 text-xs sm:text-sm font-medium rounded-full border transition ${currentPage === 1
              ? "text-gray-300 border-gray-200 bg-gray-100 cursor-not-allowed"
              : "bg-white text-gray-700 border-gray-200 hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            }`}
        >
          Previous
        </button>

        {getPaginationRange().map((page, idx) =>
          page === "..." ? (
            <span key={idx} className="px-2 text-gray-400 select-none text-sm">
              ...
            </span>
          ) : (
            <button
              key={idx}
              type="button"
              aria-current={currentPage === page ? "page" : undefined}
              onClick={() => onPageChange(page as number)}
              className={`min-w-[32px] h-8 px-2.5 text-xs sm:text-sm font-medium rounded-full transition tabular-nums ${currentPage === page
                  ? "bg-[var(--brand-primary)] text-white shadow-sm"
                  : "text-gray-700 hover:bg-gray-200/70"
                }`}
            >
              {page}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages || totalPages === 0}
          className={`px-3 py-1.5 text-xs sm:text-sm font-medium rounded-full border transition ${currentPage === totalPages || totalPages === 0
              ? "text-gray-300 border-gray-200 bg-gray-100 cursor-not-allowed"
              : "bg-white text-gray-700 border-gray-200 hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            }`}
        >
          Next
        </button>
      </div>
    </div>
  );
}
