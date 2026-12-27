import React from "react";
import {
  Card,
  CardContent,
  CardHeader
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Pagination } from "@/components/ui/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { ArrowUp, ArrowDown, ArrowUpDown } from "lucide-react";
import { useTranslations } from "next-intl";

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  data: T[];
  isLoading?: boolean;
  sortConfig?: SortConfig;
  onSort?: (key: any) => void;
  enableRowSelection?: boolean;
  selectedRowIds?: (string | number)[];
  onSelectRow?: (rowId: any, selected: boolean) => void;
  onSelectAll?: (selected: boolean, pageRowIds: any[]) => void;
  pageSize?: number;
  pageSizeOptions?: number[];
  currentPage?: number;
  totalCount?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  searchTerm?: string;
  onSearchChange?: (term: string) => void;
  searchPlaceholder?: string;
  emptyMessage?: string;
  rowClassName?: (row: T) => string;
  keyExtractor: (row: T, index: number) => string;
  renderMobileCard?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  toolbarActions?: React.ReactNode;
  bulkActions?: React.ReactNode;
  className?: string;
}

export interface ColumnDef<T> {
  id?: string;
  header: React.ReactNode;
  accessorKey?: keyof T;
  cell?: (row: T, rowIndex: number) => React.ReactNode;
  sortable?: boolean;
  className?: string;
}

export interface SortConfig {
  key: string;
  direction: "asc" | "desc";
}

export function DataTable<T>({
  columns,
  data,
  isLoading = false,
  sortConfig,
  onSort,
  enableRowSelection = false,
  selectedRowIds = [],
  onSelectRow,
  onSelectAll,
  pageSize = 10,
  pageSizeOptions,
  currentPage = 1,
  totalCount = 0,
  onPageChange,
  onPageSizeChange,
  searchTerm,
  onSearchChange,
  searchPlaceholder,
  emptyMessage,
  rowClassName,
  keyExtractor,
  renderMobileCard,
  onRowClick,
  toolbarActions,
  bulkActions,
  className,
}: DataTableProps<T>) {
  const tCommon = useTranslations("common");

  const totalPages = Math.ceil(totalCount / pageSize);
  const pageRowIds = React.useMemo(() => data.map((row, index) => keyExtractor(row, index)), [data, keyExtractor]);
  const isAllSelected = pageRowIds.length > 0 && pageRowIds.every(id => selectedRowIds.includes(id));
  const isSomeSelected = pageRowIds.some(id => selectedRowIds.includes(id)) && !isAllSelected;

  const effectivePageSizeOptions = React.useMemo(() => {
    const baseOptions = pageSizeOptions && pageSizeOptions.length > 0 ? pageSizeOptions : [5, 10, 20, 50, 100];
    const set = new Set(baseOptions);
    if (pageSize) {
      set.add(pageSize);
    }
    return Array.from(set).filter((s): s is number => typeof s === "number" && s > 0).sort((a, b) => a - b);
  }, [pageSizeOptions, pageSize]);

  return (
    <Card className={cn("flex flex-col flex-1 p-2.5 sm:p-4 shadow-sm", className)}>
      <CardHeader className="p-0 mb-4 space-y-3">
        {(onSearchChange || toolbarActions) && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 w-full">
            {onSearchChange && (
              <div className="relative min-w-0 w-full sm:min-w-[200px] flex-1 sm:max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder={searchPlaceholder || tCommon("search")}
                  value={searchTerm || ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="pl-9 h-10 text-xs sm:text-sm w-full bg-background"
                />
              </div>
            )}

            {toolbarActions && (
              <div className="flex items-center gap-2 flex-wrap">
                {toolbarActions}
              </div>
            )}
          </div>
        )}

        {selectedRowIds.length > 0 && bulkActions && (
          <div className="flex items-center justify-between flex-wrap gap-2.5 p-2 sm:px-3 sm:py-2 rounded-lg bg-primary/5 border border-primary/20 animate-in fade-in slide-in-from-top-1 duration-200">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-xs font-semibold bg-primary text-primary-foreground">
                {selectedRowIds.length}
              </span>
              <span>
                {tCommon("itemSelected", { count: selectedRowIds.length })}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {bulkActions}
            </div>
          </div>
        )}
      </CardHeader>

      <CardContent className="p-0 relative flex flex-col flex-1">
        {/* Desktop View */}
        <div className="hidden md:block w-full overflow-x-auto">
          <Table className="w-full">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {enableRowSelection && (
                  <TableHead className="w-12 pl-4">
                    <Checkbox
                      checked={isAllSelected || (isSomeSelected ? "indeterminate" : false)}
                      onCheckedChange={(checked) => onSelectAll?.(!!checked, pageRowIds)}
                      aria-label="Select all"
                    />
                  </TableHead>
                )}
                {columns.map((col, i) => (
                  <TableHead 
                    key={col.id || i.toString()} 
                    className={cn(col.className, col.sortable && col.accessorKey ? "cursor-pointer select-none hover:text-foreground group" : "")}
                    onClick={() => {
                      if (col.sortable && col.accessorKey && onSort) {
                        onSort(col.accessorKey);
                      }
                    }}
                  >
                    <div className={cn("flex items-center gap-1.5", col.className?.includes("text-right") || col.className?.includes("justify-end") ? "justify-end" : col.className?.includes("text-center") ? "justify-center" : "")}>
                      {col.header}
                      {col.sortable && col.accessorKey && (
                        <div className="w-4">
                          {sortConfig?.key === col.accessorKey ? (
                            sortConfig.direction === "asc" ? <ArrowUp className="h-3.5 w-3.5 text-foreground" /> : <ArrowDown className="h-3.5 w-3.5 text-foreground" />
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/40 group-hover:text-foreground/80 transition-all" />
                          )}
                        </div>
                      )}
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && data.length === 0 ? (
                Array.from({ length: pageSize || 5 }).map((_, idx) => (
                  <TableRow key={idx}>
                    {enableRowSelection && (
                      <TableCell className="pl-4">
                        <Skeleton className="h-4 w-4 rounded" />
                      </TableCell>
                    )}
                    {columns.map((col, cIdx) => (
                      <TableCell key={cIdx}>
                        <Skeleton className="h-5 w-[80%] rounded" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={columns.length + (enableRowSelection ? 1 : 0)} className="h-48">
                    <EmptyState title={emptyMessage || tCommon("noData") || "No data available."} />
                  </TableCell>
                </TableRow>
              ) : (
                data.map((row, rowIndex) => {
                  const rowId = keyExtractor(row, rowIndex);
                  const isSelected = selectedRowIds.includes(rowId);
                  return (
                    <TableRow
                      key={rowId}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('[role="checkbox"]')) return;
                        onRowClick?.(row);
                      }}
                      className={cn(onRowClick ? "cursor-pointer hover:bg-muted/50" : "", isSelected ? "bg-muted/30" : "", rowClassName?.(row) || "")}
                    >
                      {enableRowSelection && (
                        <TableCell className="pl-4">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => onSelectRow?.(rowId, !!checked)}
                            aria-label="Select row"
                          />
                        </TableCell>
                      )}
                      {columns.map((col, colIndex) => (
                        <TableCell key={col.id || colIndex.toString()} className={col.className}>
                          {col.cell ? col.cell(row, rowIndex) : col.accessorKey ? String((row as any)[col.accessorKey] || "") : null}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile View */}
        <div className="md:hidden space-y-3 w-full">
          {isLoading && data.length === 0 ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="border rounded-lg p-4 shadow-sm bg-card space-y-3">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-3/4" />
                <div className="flex justify-between pt-2">
                  <Skeleton className="h-3 w-1/4" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
              </div>
            ))
          ) : data.length === 0 ? (
            <div className="border rounded-lg bg-card shadow-sm">
              <EmptyState title={emptyMessage || tCommon("noData") || "No data available."} />
            </div>
          ) : (
            data.map((row, rowIndex) => {
              const rowId = keyExtractor(row, rowIndex);
              const isSelected = selectedRowIds.includes(rowId);
              return (
                <div 
                  key={rowId} 
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('[role="checkbox"]')) return;
                    onRowClick?.(row);
                  }}
                  className="relative"
                >
                  {enableRowSelection && (
                    <div className="absolute top-4 left-4 z-10">
                       <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => onSelectRow?.(rowId, !!checked)}
                       />
                    </div>
                  )}
                  {renderMobileCard ? (
                    renderMobileCard(row)
                  ) : (
                    <div className={`border rounded-lg p-4 shadow-sm bg-card space-y-3 ${rowClassName?.(row) || ""} ${enableRowSelection ? "pl-12" : ""}`}>
                      {columns.map((col, colIndex) => (
                        <div key={col.id || colIndex.toString()} className="flex justify-between items-center gap-4 py-1 border-b border-border/50 last:border-0 last:pb-0">
                          <div className="text-xs text-muted-foreground font-medium">
                            {col.header}
                          </div>
                          <div className="text-sm text-right flex items-center justify-end">
                            {col.cell ? col.cell(row, rowIndex) : col.accessorKey ? String((row as any)[col.accessorKey] || "") : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Pagination */}
        {(onPageChange || onPageSizeChange) && (
          <div className="flex flex-col md:flex-row justify-between items-center pt-4 sm:pt-6 mt-4 border-t gap-4">
            <div className="flex flex-col sm:flex-row items-center gap-4 w-full md:w-auto">
              <div className="text-sm text-muted-foreground whitespace-nowrap text-center sm:text-left">
                Showing {data.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} to {Math.min(currentPage * pageSize, totalCount)} of {totalCount} entries
              </div>
              {onPageSizeChange && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground whitespace-nowrap">Rows per page:</span>
                  <Select value={pageSize.toString()} onValueChange={(value) => onPageSizeChange(parseInt(value))} disabled={isLoading}>
                    <SelectTrigger className="h-8 w-[70px] bg-background text-foreground font-medium text-xs">
                      <SelectValue placeholder={pageSize.toString()}>
                        {pageSize}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="z-[9999]">
                      {effectivePageSizeOptions.map((size) => (
                        <SelectItem key={size} value={size.toString()}>{size}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            {onPageChange && totalPages > 1 && (
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={onPageChange}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

