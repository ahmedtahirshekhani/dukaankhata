"use client";

import { useTranslations, useLocale } from "next-intl";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import { usePermissions } from "@/hooks/use-permissions";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { DataTable, ColumnDef } from "@/components/ui/data-table";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Percent,
  FileDown,
  Printer,
  Loader2,
  ArrowLeft,
  Receipt,
  Package,
} from "lucide-react";
import { exportProfitabilityToExcel } from "@/lib/excel";
import { capitalizeShopName, formatCurrency, formatStatementDate, cn } from "@/lib/utils";
import { toHTMLDateString, getDaysAgoHTMLDate, getTodayHTMLDate } from "@/lib/date-utils";
import { ProfitabilityExpense } from "@/types/reports";
import { ReportDatePresets, getPresetDateRange } from "@/components/reports/report-date-presets";
import { ReportPdfHeader, ReportPdfKpi } from "@/components/reports/report-pdf-header";
import { ReportPdfModal } from "@/components/reports/report-pdf-modal";
import {
  PdfTable,
  PdfTableHeader,
  PdfTableBody,
  PdfTableRow,
  PdfTableCell,
  PdfTableHead,
} from "@/components/reports/pdf-table";

export default function ProfitabilityReportPage() {
  const locale = useLocale();
  const tNav = useTranslations("navigation");
  const tCommon = useTranslations("common");
  const tProfit = useTranslations("profitabilityPage");
  const { can } = usePermissions();

  // Date States (defaults to thisMonth)
  const defaultDateRange = useMemo(() => getPresetDateRange("thisMonth"), []);
  const [fromDate, setFromDate] = useState<string>(defaultDateRange.fromDate);
  const [toDate, setToDate] = useState<string>(defaultDateRange.toDate);

  // Data States
  const [summary, setSummary] = useState<any>({
    totalRevenue: 0,
    totalCOGS: 0,
    grossProfit: 0,
    totalExpenses: 0,
    operatingProfit: 0,
    profitMargin: 0,
    totalOrders: 0,
    totalExpenseItems: 0,
    avgOrderValue: 0,
    avgExpenseValue: 0,
  });
  const [breakdown, setBreakdown] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [expensesByCategory, setExpensesByCategory] = useState<any[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [loading, setLoading] = useState(true);
  const [hasSearched, setHasSearched] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Active preset filter state
  const [activePreset, setActivePreset] = useState<string>("thisMonth");

  // Branding
  const [branding, setBranding] = useState({
    name: "",
    address: "",
    phone: "",
    email: "",
    logo: null as string | null,
  });

  // Refs
  const abortControllerRef = useRef<AbortController | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  // Load branding
  useEffect(() => {
    const loadBranding = async () => {
      try {
        const res = await fetch(`/${locale}/api/configuration/assets`);
        if (res.ok) {
          const data = await res.json();
          setBranding({
            name: capitalizeShopName(data.companyName || ""),
            address: data.companyAddress || "",
            phone: data.companyPhone || "",
            email: data.companyEmail || "",
            logo: data.companyLogo || null,
          });
        }
      } catch (err) {
        console.error("Failed to load branding", err);
      }
    };
    loadBranding();
  }, [locale]);

  // Auto-fetch report when dates are set
  useEffect(() => {
    if (fromDate && toDate && !hasSearched) {
      fetchReport();
    }
  }, [fromDate, toDate]);

  // Fetch report data
  const fetchReport = useCallback(
    async (isExportMode = false) => {
      if (!fromDate || !toDate) return;

      if (!isExportMode) {
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        abortControllerRef.current = new AbortController();
        setLoading(true);
      }

      try {
        const params = new URLSearchParams({
          fromDate,
          toDate,
          page: String(isExportMode ? 1 : currentPage),
          limit: String(isExportMode ? -1 : pageSize),
        });

        const signal = !isExportMode ? abortControllerRef.current?.signal : undefined;
        const res = await fetch(`/${locale}/api/reports/profitability?${params.toString()}`, {
          signal,
        });

        if (res.ok) {
          const data = await res.json();
          setSummary(data.summary || {});
          setBreakdown(data.breakdown || []);
          setExpenses(data.expenses || []);
          setExpensesByCategory(data.expensesByCategory || []);
          setTotalPages(data.pagination?.totalPages || 1);
          setHasSearched(true);
        }
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          console.error("Failed to fetch profitability report:", err);
        }
      } finally {
        if (!isExportMode) setLoading(false);
      }
    },
    [fromDate, toDate, currentPage, pageSize, locale]
  );

  // Handle generate report
  const handleGenerateReport = () => {
    setCurrentPage(1);
    setHasSearched(false);
    setTimeout(() => fetchReport(), 100);
  };

  const handleSelectPreset = (preset: string, newFrom: string, newTo: string) => {
    setActivePreset(preset);
    setFromDate(newFrom);
    setToDate(newTo);
    setCurrentPage(1);
  };

  // Refetch report when currentPage changes
  useEffect(() => {
    if (hasSearched && currentPage > 1) {
      fetchReport();
    }
  }, [currentPage, hasSearched, fetchReport]);

  const isFormValid = useMemo(() => Boolean(fromDate && toDate), [fromDate, toDate]);

  // PDF Export
  const handleExportPdf = useCallback(async () => {
    setIsExportingPdf(true);
    try {
      await fetchReport(true);
      await new Promise((resolve) => setTimeout(resolve, 300));

      if (!reportRef.current) return;

      const mod = await import("html2pdf.js");
      const html2pdf = (mod as any).default || mod;

      await html2pdf()
        .set({
          margin: [6, 6, 16, 6],
          filename: `profitability-report-${fromDate}_to_${toDate}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            letterRendering: true,
            scrollY: 0,
            scrollX: 0,
          },
          jsPDF: {
            unit: "mm",
            format: "a4",
            orientation: "portrait",
          },
          pagebreak: { mode: ["css", "legacy"], avoid: ["tr", ".pdf-avoid-break"] },
        })
        .from(reportRef.current)
        .toPdf()
        .get("pdf")
        .then((pdf: any) => {
          const totalPages = pdf.internal.getNumberOfPages();
          for (let i = 1; i <= totalPages; i++) {
            pdf.setPage(i);
            pdf.setFont("helvetica", "italic");
            pdf.setFontSize(8);
            pdf.setTextColor(148, 163, 184);
            pdf.text(
              tCommon("pdfWatermarkText"),
              210 / 2,
              297 - 5,
              { align: "center" }
            );
          }
        })
        .save();
    } catch (error) {
      console.error("PDF export failed:", error);
    } finally {
      setIsExportingPdf(false);
    }
  }, [fetchReport, fromDate, toDate, tCommon]);

  // Excel Export
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      await fetchReport(true);
      setTimeout(() => {
        exportProfitabilityToExcel(
          { summary, breakdown, expenses, expensesByCategory } as any,
          `profitability-report-${fromDate}_to_${toDate}.xlsx`
        );
        setIsExporting(false);
      }, 500);
    } catch (err) {
      console.error("Export to Excel failed:", err);
      setIsExporting(false);
    }
  };

  const grossMarginPct = useMemo(() => {
    const rev = Number(summary.totalRevenue) || 0;
    const gp = Number(summary.grossProfit) || 0;
    return rev > 0 ? Math.round((gp / rev) * 1000) / 10 : 0;
  }, [summary.totalRevenue, summary.grossProfit]);

  const pdfKpis: ReportPdfKpi[] = useMemo(() => [
    { label: tProfit("netSales") || "Net Sales", value: formatCurrency(summary.totalRevenue, true) },
    { label: tProfit("costOfGoodsSold") || "COGS", value: formatCurrency(summary.totalCOGS, true) },
    { label: tProfit("grossProfit") || "Gross Profit", value: `${formatCurrency(summary.grossProfit, true)} (${grossMarginPct}%)`, highlight: true },
    { label: tProfit("totalExpenses") || "Expenses", value: formatCurrency(summary.totalExpenses, true) },
    { label: tProfit("netProfit") || "Net Profit", value: `${formatCurrency(summary.operatingProfit, true)} (${(summary.profitMargin || 0).toFixed(1)}%)`, highlight: true },
  ], [summary, grossMarginPct, tProfit]);

  const expenseColumns: ColumnDef<ProfitabilityExpense>[] = useMemo(
    () => [
      {
        id: "date",
        accessorKey: "date",
        header: tProfit("date") || "Date",
        className: "w-[120px] text-xs text-muted-foreground",
        cell: (row) => formatStatementDate(row.date),
      },
      {
        id: "category",
        accessorKey: "category",
        header: tProfit("category") || "Category",
        className: "w-[140px] text-xs font-semibold text-foreground",
        cell: (row) => row.category || "-",
      },
      {
        id: "description",
        accessorKey: "description",
        header: tProfit("description") || "Description",
        className: "min-w-[200px] text-xs",
        cell: (row) => row.description || "-",
      },
      {
        id: "amount",
        header: <div className="text-right">{tProfit("amount") || "Amount"}</div>,
        className: "w-[120px] text-right font-bold text-rose-600 text-xs",
        cell: (row) => formatCurrency(row.amount || 0),
      },
    ],
    [tCommon, tProfit]
  );

  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    setActivePreset("");
    if (toDate && val > toDate) {
      setToDate(val);
    }
  };

  const handleToDateChange = (val: string) => {
    setActivePreset("");
    if (fromDate && val < fromDate) {
      setToDate(fromDate);
    } else {
      setToDate(val);
    }
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* Top Page Header */}
      <PageHeader
        backHref={`/${locale}/admin/reports`}
        title={tProfit("title") || "Profitability Report"}
        description={tProfit("description") || "Comprehensive breakdown of revenue, COGS, and expenses"}
        actions={
          can("reports", "export_profitability") && hasSearched ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={isExporting || !hasSearched}
                className="h-7 text-[11px] px-2 gap-1 w-full justify-center"
              >
                {isExporting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FileDown className="h-3 w-3" />
                )}
                <span>{tCommon("exportExcel") || "Export Excel"}</span>
              </Button>

              <Button
                size="sm"
                onClick={handleExportPdf}
                disabled={isExportingPdf || !hasSearched}
                className="h-7 text-[11px] px-2 gap-1 bg-sky-500 hover:bg-sky-600 text-white shadow-none w-full justify-center"
              >
                {isExportingPdf ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Printer className="h-3 w-3" />
                )}
                <span>{tCommon("downloadPdf") || "Download PDF"}</span>
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Date Filter */}
      <Card className="bg-card shadow-sm border-border/50">
        <CardContent className="p-4 sm:p-5">
          <div className="mb-4">
            <ReportDatePresets
              activePreset={activePreset}
              onSelectPreset={handleSelectPreset}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 sm:gap-4">
            <div className="col-span-1 sm:col-span-2">
              <label className="text-xs sm:text-sm font-medium text-muted-foreground block mb-1.5">
                {tCommon("from") || "From"}
              </label>
              <DatePicker
                value={fromDate}
                max={toDate}
                onChange={handleFromDateChange}
                placeholder="DD-MM-YYYY"
                className="w-full text-xs sm:text-sm h-9 sm:h-10"
              />
            </div>
            <div className="col-span-1 sm:col-span-2">
              <label className="text-xs sm:text-sm font-medium text-muted-foreground block mb-1.5">
                {tCommon("to") || "To"}
              </label>
              <DatePicker
                value={toDate}
                min={fromDate}
                onChange={handleToDateChange}
                placeholder="DD-MM-YYYY"
                className="w-full text-xs sm:text-sm h-9 sm:h-10"
              />
            </div>
            <div className="flex items-end col-span-1 sm:col-span-2">
              <Button
                onClick={handleGenerateReport}
                disabled={!isFormValid || loading}
                className="w-full text-xs sm:text-sm h-9 sm:h-10"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {tCommon("loading")}
                  </>
                ) : (
                  tProfit("generate") || "Generate Report"
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary KPI Cards — Reconciled P&L Flow: Net Sales -> COGS -> Gross Profit -> Expenses -> Net Operating Profit */}
      <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
        <StatCard
          title={tProfit("netSales") || "Net Sales"}
          value={formatCurrency(summary.totalRevenue, true)}
          subValue={
            (summary.returnsCount || 0) > 0
              ? `${summary.totalOrders || 0} ${tProfit("orders") || "orders"} • ${summary.returnsCount} ${tProfit("returns") || "returns"}`
              : `${summary.totalOrders || 0} ${tProfit("orders") || "orders"}`
          }
          valueClassName={(summary.totalRevenue || 0) < 0 ? "text-rose-600 dark:text-rose-400" : "text-indigo-700 dark:text-indigo-300"}
          icon={TrendingUp}
          isLoading={loading}
        />
        <StatCard
          title={tProfit("costOfGoodsSold") || "Cost of Goods (COGS)"}
          value={formatCurrency(summary.totalCOGS, true)}
          subValue={
            (summary.returnedCOGS || 0) > 0
              ? `Ret: ${formatCurrency(-(summary.returnedCOGS || 0), true)}`
              : (summary.totalRevenue || 0) > 0
              ? `${(((summary.totalCOGS || 0) / summary.totalRevenue) * 100).toFixed(1)}% of sales`
              : undefined
          }
          valueClassName={(summary.totalCOGS || 0) < 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
          icon={Package}
          isLoading={loading}
        />
        <StatCard
          title={tProfit("grossProfit") || "Gross Profit"}
          value={formatCurrency(summary.grossProfit, true)}
          subValue={`${grossMarginPct}% ${tProfit("grossMargin") || "gross margin"}`}
          valueClassName={
            (summary.grossProfit || 0) < 0
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400"
          }
          icon={Receipt}
          isLoading={loading}
        />
        <StatCard
          title={tProfit("totalExpenses") || "Operating Expenses"}
          value={formatCurrency(summary.totalExpenses, true)}
          subValue={`${summary.totalExpenseItems || 0} ${tProfit("expenses") || "expenses"}`}
          isExpense={true}
          icon={TrendingDown}
          isLoading={loading}
        />
        <StatCard
          title={tProfit("netProfit") || "Net Profit"}
          value={formatCurrency(summary.operatingProfit, true)}
          subValue={`${(summary.profitMargin || 0).toFixed(1)}% ${tProfit("netMargin") || "net margin"}`}
          valueClassName={
            (summary.operatingProfit || 0) < 0
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400"
          }
          icon={DollarSign}
          isLoading={loading}
        />
      </div>

      {/* Report Content */}
      {hasSearched && !loading && (
        <div className="flex flex-col gap-4 sm:gap-6">
          {/* Main Financial Table */}
          <Card className="bg-card shadow-sm border-border/50 overflow-x-auto">
            <CardContent className="p-0">
              <div className="w-full overflow-x-auto">
                <table className="w-full text-xs sm:text-sm sm:min-w-[600px] min-w-full">
                  <thead>
                    <tr className="bg-muted/50 border-b">
                      <th className="text-left font-semibold py-3 px-4 sm:px-6 text-muted-foreground">{tProfit("account") || "Account"}</th>
                      <th className="text-right font-semibold py-3 px-4 sm:px-6 text-muted-foreground">{tProfit("total") || "Total"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Operating Income */}
                    <tr className="bg-muted/30">
                      <td colSpan={2} className="font-bold py-3 px-4 sm:px-6 text-sm sm:text-base text-foreground">{tProfit("operatingIncome") || "Operating Income"}</td>
                    </tr>
                    <tr className="border-b">
                      <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("grossSales") || "Gross Sales (Invoices / Orders)"}</td>
                      <td className="text-right py-2.5 px-4 sm:px-6 font-medium">{formatCurrency(summary.grossSales ?? summary.ordersRevenue ?? 0)}</td>
                    </tr>
                    <tr className="border-b">
                      <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("salesDiscount") || "Less: Sales Discount"}</td>
                      <td className={cn(
                        "text-right py-2.5 px-4 sm:px-6 font-medium",
                        (summary.totalDiscounts || 0) > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                      )}>
                        {(summary.totalDiscounts || 0) > 0 ? formatCurrency(-(summary.totalDiscounts || 0)) : formatCurrency(0)}
                      </td>
                    </tr>
                    <tr className="border-b">
                      <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("salesReturns") || "Less: Sales Returns"}</td>
                      <td className={cn(
                        "text-right py-2.5 px-4 sm:px-6 font-medium",
                        (summary.totalSaleReturns || 0) > 0 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"
                      )}>
                        {(summary.totalSaleReturns || 0) > 0 ? formatCurrency(-(summary.totalSaleReturns || 0)) : formatCurrency(0)}
                      </td>
                    </tr>
                    {(summary.shippingAndCharges || 0) > 0 && (
                      <tr className="border-b">
                        <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("shippingAndCharges") || "Shipping & Other Charges"}</td>
                        <td className="text-right py-2.5 px-4 sm:px-6 font-medium">{formatCurrency(summary.shippingAndCharges || 0)}</td>
                      </tr>
                    )}
                    <tr className="border-b">
                      <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("counterSales") || "Counter Sales"}</td>
                      <td className="text-right py-2.5 px-4 sm:px-6 font-medium">{formatCurrency(summary.counterSalesRevenue || 0)}</td>
                    </tr>
                    <tr className="bg-muted/30 border-b">
                      <td className="font-bold py-3 px-4 sm:px-6 text-foreground">{tProfit("totalFor", { name: tProfit("operatingIncome") || "Operating Income" })}</td>
                      <td className={cn(
                        "text-right font-bold py-3 px-4 sm:px-6",
                        (summary.totalRevenue || 0) < 0 ? "text-rose-600 dark:text-rose-400" : ""
                      )}>
                        {formatCurrency(summary.totalRevenue)}
                      </td>
                    </tr>

                    {/* Cost of Goods Sold */}
                    <tr className="bg-muted/30">
                      <td colSpan={2} className="font-bold py-3 px-4 sm:px-6 text-sm sm:text-base text-foreground mt-2">{tProfit("costOfGoodsSold") || "Cost of Goods Sold (COGS)"}</td>
                    </tr>
                    {(summary.returnedCOGS || 0) > 0 && (
                      <>
                        <tr className="border-b">
                          <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("grossCogs") || "Gross Cost of Goods Sold"}</td>
                          <td className="text-right py-2.5 px-4 sm:px-6 font-medium">{formatCurrency(summary.grossCOGS || 0)}</td>
                        </tr>
                        <tr className="border-b">
                          <td className="py-2.5 px-6 sm:px-10 text-muted-foreground">{tProfit("returnedCogs") || "Less: Cost of Returned Goods"}</td>
                          <td className="text-right py-2.5 px-4 sm:px-6 font-medium text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(-(summary.returnedCOGS || 0))}
                          </td>
                        </tr>
                      </>
                    )}
                    <tr className="bg-muted/30 border-b">
                      <td className="font-bold py-3 px-4 sm:px-6 text-foreground">{tProfit("totalFor", { name: tProfit("costOfGoodsSold") || "Cost of Goods Sold" })}</td>
                      <td className={cn(
                        "text-right font-bold py-3 px-4 sm:px-6",
                        (summary.totalCOGS || 0) < 0 ? "text-emerald-600 dark:text-emerald-400" : ""
                      )}>
                        {formatCurrency(summary.totalCOGS)}
                      </td>
                    </tr>

                    {/* Gross Profit */}
                    <tr className="border-b-2 border-b-muted-foreground/30 bg-muted/40">
                      <td className="font-bold py-4 px-4 sm:px-6 text-sm sm:text-base">{tProfit("grossProfit") || "Gross Profit"}</td>
                      <td className={cn(
                        "text-right font-bold py-4 px-4 sm:px-6 text-sm sm:text-base",
                        (summary.grossProfit || 0) < 0 ? "text-rose-600 dark:text-rose-400" : ""
                      )}>
                        {formatCurrency(summary.grossProfit)}
                      </td>
                    </tr>

                    {/* Operating Expense */}
                    <tr className="bg-muted/30">
                      <td colSpan={2} className="font-bold py-3 px-4 sm:px-6 text-sm sm:text-base text-foreground mt-2">{tProfit("operatingExpense") || "Operating Expenses"}</td>
                    </tr>
                    {expensesByCategory.map((exp: any, idx: number) => (
                      <tr key={idx} className="border-b border-border/50">
                        <td className="py-2.5 px-6 sm:px-10 text-muted-foreground break-words whitespace-normal max-w-[150px] sm:max-w-none">{exp.category}</td>
                        <td className={cn(
                          "text-right py-2.5 px-4 sm:px-6 font-medium",
                          exp.amount < 0 ? "text-emerald-600 dark:text-emerald-400 font-semibold" : ""
                        )}>
                          {formatCurrency(exp.amount)}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-b border-b-muted-foreground/30 bg-muted/30">
                      <td className="font-bold py-3 px-4 sm:px-6 text-foreground border-t">{tProfit("totalFor", { name: tProfit("operatingExpense") || "Operating Expenses" })}</td>
                      <td className="text-right font-bold py-3 px-4 sm:px-6 border-t">{formatCurrency(summary.totalExpenses)}</td>
                    </tr>

                    {/* Operating Profit */}
                    <tr className="bg-muted/50 font-bold border-t-2 border-t-muted-foreground/40">
                      <td className="font-extrabold py-4 px-4 sm:px-6 text-base sm:text-lg text-foreground">{tProfit("operatingProfit") || "Operating Profit"}</td>
                      <td className={cn(
                        "text-right font-extrabold py-4 px-4 sm:px-6 text-base sm:text-lg",
                        (summary.operatingProfit || 0) < 0 ? "text-rose-600 dark:text-rose-400" : ""
                      )}>
                        {formatCurrency(summary.operatingProfit)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Detailed Itemized Expenses Section with DataTable */}
          {/* {expenses && expenses.length > 0 && (
            <div className="space-y-2 mt-2">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-rose-500" />
                <h3 className="font-bold text-sm text-foreground">
                  {tProfit("detailedExpenses") || "Detailed Expense Records"}
                </h3>
              </div>
              <DataTable
                columns={expenseColumns}
                data={expenses}
                isLoading={loading}
                pageSize={pageSize}
                currentPage={currentPage}
                totalCount={summary.totalExpenseItems || expenses.length}
                onPageChange={(p) => setCurrentPage(p)}
                onPageSizeChange={(s) => setPageSize(s)}
                keyExtractor={(exp, idx) => String(exp.id || exp._id || idx)}
                emptyMessage={tProfit("noExpenses") || "No expense items found"}
              />
            </div>
          )} */}

          {/* No Data State */}
          {summary.totalRevenue === 0 &&
            summary.totalExpenses === 0 &&
            (summary.totalOrders || 0) === 0 &&
            (summary.returnsCount || 0) === 0 && (
            <Card className="bg-card shadow-sm border-border/50 mt-4">
              <CardContent className="py-8 sm:py-12 text-center">
                <p className="text-muted-foreground text-sm sm:text-base">{tProfit("noData") || "No data found for the selected period."}</p>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* PDF Preview & Auto-Download Modal */}
      <ReportPdfModal
        isOpen={isExportingPdf}
        onOpenChange={setIsExportingPdf}
        title="PDF Report Preview"
        description="Preparing & downloading your A4 profitability report PDF..."
        reportRef={reportRef}
        width="700px"
        isPortrait={true}
      >
        {/* Reusable Global Report PDF Header with Branding, Meta & KPIs */}
        <ReportPdfHeader
          branding={branding}
          title="PROFITABILITY REPORT"
          fromDate={fromDate}
          toDate={toDate}
          kpis={pdfKpis}
        />

        {/* Financial Summary Table using Reusable PdfTable */}
        <PdfTable tableStyle={{ tableLayout: "fixed", width: "100%" }}>
          <PdfTableHeader>
            <PdfTableRow isHeader>
              <PdfTableHead width="70%" style={{ padding: "6px 12px" }}>
                {tProfit("accountDescription") || "Account Description"}
              </PdfTableHead>
              <PdfTableHead width="30%" align="right" style={{ padding: "6px 12px", textAlign: "right" }}>
                {tProfit("amount") || "Amount"}
              </PdfTableHead>
            </PdfTableRow>
          </PdfTableHeader>
          <PdfTableBody>
            {/* Operating Income */}
            <PdfTableRow style={{ backgroundColor: "#f1f5f9", fontWeight: "bold", borderBottom: "1px solid #cbd5e1" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("operatingIncome") || "Operating Income"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right" }}>
                &nbsp;
              </PdfTableCell>
            </PdfTableRow>
            <PdfTableRow>
              <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                {tProfit("grossSales") || "Gross Sales (Invoices / Orders)"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap" }}>
                {formatCurrency(summary.grossSales ?? summary.ordersRevenue ?? 0)}
              </PdfTableCell>
            </PdfTableRow>
            <PdfTableRow>
              <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                {tProfit("salesDiscount") || "Less: Sales Discount"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap", color: (summary.totalDiscounts || 0) > 0 ? "#d97706" : "#475569" }}>
                {(summary.totalDiscounts || 0) > 0 ? formatCurrency(-(summary.totalDiscounts || 0)) : formatCurrency(0)}
              </PdfTableCell>
            </PdfTableRow>
            <PdfTableRow>
              <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                {tProfit("salesReturns") || "Less: Sales Returns"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap", color: (summary.totalSaleReturns || 0) > 0 ? "#e11d48" : "#475569" }}>
                {(summary.totalSaleReturns || 0) > 0 ? formatCurrency(-(summary.totalSaleReturns || 0)) : formatCurrency(0)}
              </PdfTableCell>
            </PdfTableRow>
            {(summary.shippingAndCharges || 0) > 0 && (
              <PdfTableRow>
                <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                  {tProfit("shippingAndCharges") || "Shipping & Other Charges"}
                </PdfTableCell>
                <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap" }}>
                  {formatCurrency(summary.shippingAndCharges || 0)}
                </PdfTableCell>
              </PdfTableRow>
            )}
            <PdfTableRow>
              <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                {tProfit("counterSales") || "Counter Sales"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap" }}>
                {formatCurrency(summary.counterSalesRevenue || 0)}
              </PdfTableCell>
            </PdfTableRow>
            <PdfTableRow style={{ backgroundColor: "#f8fafc", fontWeight: "bold", borderBottom: "1px solid #cbd5e1" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("totalOperatingIncome") || "Total Operating Income"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" bold style={{ padding: "5.5px 12px", textAlign: "right", whiteSpace: "nowrap", color: (summary.totalRevenue || 0) < 0 ? "#e11d48" : undefined }}>
                {formatCurrency(summary.totalRevenue)}
              </PdfTableCell>
            </PdfTableRow>

            {/* Cost of Goods Sold */}
            {(summary.returnedCOGS || 0) > 0 && (
              <>
                <PdfTableRow>
                  <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                    {tProfit("grossCogs") || "Gross Cost of Goods Sold"}
                  </PdfTableCell>
                  <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap" }}>
                    {formatCurrency(summary.grossCOGS || 0)}
                  </PdfTableCell>
                </PdfTableRow>
                <PdfTableRow>
                  <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                    {tProfit("returnedCogs") || "Less: Cost of Returned Goods"}
                  </PdfTableCell>
                  <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right", fontWeight: 500, whiteSpace: "nowrap", color: "#059669" }}>
                    {formatCurrency(-(summary.returnedCOGS || 0))}
                  </PdfTableCell>
                </PdfTableRow>
              </>
            )}
            <PdfTableRow style={{ backgroundColor: "#f1f5f9", fontWeight: "bold", borderBottom: "1px solid #cbd5e1" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("cogs") || "Cost of Goods Sold (COGS)"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" bold style={{ padding: "5.5px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                {formatCurrency(summary.totalCOGS)}
              </PdfTableCell>
            </PdfTableRow>

            {/* Gross Profit */}
            <PdfTableRow style={{ backgroundColor: "#e2e8f0", fontWeight: "bold", borderBottom: "2px solid #94a3b8" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("grossProfit") || "Gross Profit"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" bold style={{ padding: "5.5px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                {formatCurrency(summary.grossProfit)}
              </PdfTableCell>
            </PdfTableRow>

            {/* Operating Expenses */}
            <PdfTableRow style={{ backgroundColor: "#f1f5f9", fontWeight: "bold", borderBottom: "1px solid #cbd5e1" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("operatingExpenses") || "Operating Expenses"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" style={{ padding: "5.5px 12px", textAlign: "right" }}>
                &nbsp;
              </PdfTableCell>
            </PdfTableRow>
            {expensesByCategory.map((exp: any, idx: number) => (
              <PdfTableRow key={idx} isOdd={idx % 2 !== 0}>
                <PdfTableCell width="70%" style={{ padding: "5.5px 12px 5.5px 24px", color: "#475569" }}>
                  {exp.category}
                </PdfTableCell>
                <PdfTableCell
                  width="30%"
                  align="right"
                  bold
                  style={{
                    padding: "5.5px 12px",
                    textAlign: "right",
                    whiteSpace: "nowrap",
                    color: exp.amount < 0 ? "#059669" : undefined,
                  }}
                >
                  {formatCurrency(exp.amount)}
                </PdfTableCell>
              </PdfTableRow>
            ))}
            <PdfTableRow style={{ backgroundColor: "#f8fafc", fontWeight: "bold", borderBottom: "1px solid #cbd5e1" }}>
              <PdfTableCell width="70%" bold style={{ padding: "5.5px 12px" }}>
                {tProfit("totalOperatingExpenses") || "Total Operating Expenses"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" bold style={{ padding: "5.5px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                {formatCurrency(summary.totalExpenses)}
              </PdfTableCell>
            </PdfTableRow>

            {/* Operating Profit */}
            <PdfTableRow isHeader style={{ borderTop: "2px solid #0f172a" }}>
              <PdfTableCell width="70%" bold style={{ color: "#ffffff", padding: "7px 12px", textTransform: "uppercase" }}>
                {tProfit("netOperatingProfit") || "Net Operating Profit"}
              </PdfTableCell>
              <PdfTableCell width="30%" align="right" bold style={{ color: "#ffffff", padding: "7px 12px", textAlign: "right", whiteSpace: "nowrap" }}>
                {formatCurrency(summary.operatingProfit)}
              </PdfTableCell>
            </PdfTableRow>
          </PdfTableBody>
        </PdfTable>
      </ReportPdfModal>
    </div>
  );
}