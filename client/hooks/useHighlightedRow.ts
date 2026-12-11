import { useEffect, useRef } from "react";

export interface HighlightedRowOptions {
  highlightId: string | null;
  filteredIds: string[];
  pageIds: string[];
  pageSize: number;
  onPageChange: (page: number) => void;
  domPrefix: string;
}

/**
 * Moves to the page holding `highlightId` (once per id, so later pagination sticks)
 * and scrolls its row into view. Filters are never changed.
 */
export function useHighlightedRow({ highlightId, filteredIds, pageIds, pageSize, onPageChange, domPrefix }: HighlightedRowOptions) {
  const handledIdRef = useRef<string | null>(null);
  const isOnPage = highlightId !== null && pageIds.includes(highlightId);

  useEffect(() => {
    if (!highlightId || handledIdRef.current === highlightId) return;
    const index = filteredIds.indexOf(highlightId);
    if (index === -1) return;
    handledIdRef.current = highlightId;
    onPageChange(Math.floor(index / pageSize) + 1);
  }, [highlightId, filteredIds, pageSize, onPageChange]);

  useEffect(() => {
    if (!isOnPage) return;
    document.getElementById(`${domPrefix}${highlightId}`)?.scrollIntoView({ block: "center" });
  }, [highlightId, isOnPage, domPrefix]);
}
