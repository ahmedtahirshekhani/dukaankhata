import * as XLSX from "xlsx";
import { ItemWiseSaleExportItem, ItemWiseSaleSummary } from "@/types/item-wise-sales";
import {
  ExcelTransaction,
  ProfitabilityReportData,
  ProfitabilitySummary,
  ProfitabilityBreakdown,
  ProfitabilityExpense,
  ExcelProduct,
  ExcelCustomer,
  StockProduct,
  ReceivableDebtorItem,
  PurchaseReportBill,
  PurchaseReportSummary,
  SaleReportInvoice,
  SaleReportSummary,
  PartyWiseSummaryItem,
  PartyWiseReportSummary,
  PartyWiseRowItem,
  PartyWiseTabSummary,
} from "@/types/reports";
import { formatLocalizedUom, getUomShortcut } from "../uom";
import { formatStatementDate, formatStatementDateTime } from "../utils";
import { getTodayHTMLDate } from "../date-utils";

/**
 * Exports transactions to an Excel file
 * @param transactions Array of transactions to export
 * @param filename Name of the file to download
 */
export function exportTransactionsToExcel(
  transactions: ExcelTransaction[],
  filename: string = "counter-sale-transactions.xlsx"
): void {
  // Prepare data for Excel
  const excelData = transactions.map((transaction) => ({
    "Item Name": transaction.productName || "-",
    Description: transaction.productDescription || "-",
    Type: transaction.type.charAt(0).toUpperCase() + transaction.type.slice(1),
    Date: formatStatementDate((transaction as any).date || transaction.created_at),
    "Amount (Rs.)": Math.floor(transaction.amount),
    UOM: (transaction as any).uom || "Piece",
    Quantity: (transaction as any).quantity || 1,
    "Unit Price": (transaction as any).unitPrice || Math.floor(transaction.amount),
    "Customer Name": transaction.customerName || "-",
    "Customer Number": transaction.customerNumber || "-",
  }));

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Convert data to worksheet
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Item Name
    { wch: 30 }, // Description
    { wch: 12 }, // Type
    { wch: 15 }, // Date
    { wch: 15 }, // Amount
    { wch: 12 }, // UOM
    { wch: 12 }, // Quantity
    { wch: 15 }, // Unit Price
    { wch: 20 }, // Customer Name
    { wch: 18 }, // Customer Number
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Transactions");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports an Excel template with column headers only (no data)
 * @param filename Name of the file to download
 */
export function exportTransactionsTemplate(
  filename: string = "counter-sale-template.xlsx"
): void {
  // Create headers only
  const headers = [
    "Item Name",
    "Description",
    "Type",
    "Date",
    "Amount (Rs.)",
    "UOM",
    "Quantity",
    "Unit Price",
    "Customer Name",
    "Customer Number",
  ];

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Create worksheet with headers only
  const worksheet = XLSX.utils.aoa_to_sheet([headers]);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Item Name
    { wch: 30 }, // Description
    { wch: 12 }, // Type
    { wch: 15 }, // Date
    { wch: 15 }, // Amount
    { wch: 12 }, // UOM
    { wch: 12 }, // Quantity
    { wch: 15 }, // Unit Price
    { wch: 20 }, // Customer Name
    { wch: 18 }, // Customer Number
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Transactions");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

export function exportProductsToExcel(
  products: ExcelProduct[],
  filename: string = "products.xlsx"
): void {
  // Prepare data for Excel
  const excelData = products.map((product) => ({
    Name: product.name || "-",
    Description: product.description || "-",
    Type: product.type ? product.type.charAt(0).toUpperCase() + product.type.slice(1) : "Goods",
    "Sell Price (Rs.)": product.sell_price !== undefined && product.sell_price !== null ? Math.floor(product.sell_price) : "-",
    "Cost Price (Rs.)": product.cost_price !== undefined && product.cost_price !== null ? Math.floor(product.cost_price) : "-",
    Quantity: product.quantity !== undefined ? product.quantity : (product.in_stock !== undefined ? product.in_stock : "-"),
    "Unit of Measurement": formatLocalizedUom(product.unit_of_measurement) || "-",
    Category: product.category || "-",
    Branch: product.branch || "-",
  }));

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Convert data to worksheet
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Name
    { wch: 30 }, // Description
    { wch: 12 }, // Type
    { wch: 15 }, // Sell Price
    { wch: 15 }, // Cost Price
    { wch: 12 }, // Quantity
    { wch: 20 }, // Unit of Measurement
    { wch: 20 }, // Category
    { wch: 18 }, // Branch
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Products");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports a products Excel template with column headers only (no data)
 * @param filename Name of the file to download
 */
export function exportProductsTemplate(
  filename: string = "products-template.xlsx"
): void {
  // Create headers only
  const headers = [
    "Name",
    "Description",
    "Type",
    "Sell Price (Rs.)",
    "Cost Price (Rs.)",
    "Quantity",
    "Unit of Measurement",
    "Category",
    "Branch",
  ];

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Create worksheet with headers only
  const worksheet = XLSX.utils.aoa_to_sheet([headers]);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Name
    { wch: 30 }, // Description
    { wch: 12 }, // Type
    { wch: 15 }, // Sell Price
    { wch: 15 }, // Cost Price
    { wch: 12 }, // Quantity
    { wch: 20 }, // Unit of Measurement
    { wch: 20 }, // Category
    { wch: 18 }, // Branch
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Products");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

export function exportCustomersToExcel(
  customers: ExcelCustomer[],
  filename: string = "customers.xlsx"
): void {
  // Prepare data for Excel
  const excelData = customers.map((customer) => ({
    "Name": customer.name || "-",
    "Phone": customer.phone || "-",
    "Company Name": customer.company_name || "-",
    "Balance (Rs.)": customer.balance ? Math.round(customer.balance) : 0,
  }));

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Convert data to worksheet
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Name
    { wch: 20 }, // Phone
    { wch: 25 }, // Company Name
    { wch: 20 }, // Balance
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Customers");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports a customers Excel template with column headers only (no data)
 * @param filename Name of the file to download
 */
export function exportCustomersTemplate(
  filename: string = "customers-template.xlsx"
): void {
  // Create headers only
  const headers = [
    "Name",
    "Email",
    "Phone",
    "Status",
  ];

  // Create a new workbook
  const workbook = XLSX.utils.book_new();

  // Create worksheet with headers only
  const worksheet = XLSX.utils.aoa_to_sheet([headers]);

  // Set column widths for better readability
  const columnWidths = [
    { wch: 25 }, // Name
    { wch: 30 }, // Email
    { wch: 20 }, // Phone
    { wch: 12 }, // Status
  ];
  worksheet["!cols"] = columnWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(workbook, worksheet, "Customers");

  // Write the file
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Stock Report items to an Excel file with detailed valuations
 */
export function exportStockReportToExcel(
  items: StockProduct[],
  filename: string = "stock-report.xlsx"
): void {
  const excelData = items.map((item) => {
    const qty = item.quantity || 0;
    const cost = item.effective_cost_price ?? item.cost_price ?? 0;
    const sell = item.sell_price || 0;
    const damagedQty = item.damaged_quantity || 0;
    const totalCostVal = item.total_cost_value ?? (qty * cost);
    const totalRetailVal = qty * sell;
    const profitPotential = totalRetailVal - totalCostVal;

    return {
      "Product Name": item.name || "-",
      Category: item.category || "-",
      Branch: item.branch || "-",
      Quantity: qty,
      "Cost Price (Rs.)": Math.round(cost * 100) / 100,
      "Sell Price (Rs.)": Math.round(sell * 100) / 100,
      "Total Cost Valuation (Rs.)": Math.round(totalCostVal * 100) / 100,
      "Total Retail Valuation (Rs.)": Math.round(totalRetailVal * 100) / 100,
      "Profit Potential (Rs.)": Math.round(profitPotential * 100) / 100,
      "Damaged Quantity": damagedQty,
      "Damaged Valuation (Rs.)": Math.round(damagedQty * cost * 100) / 100,
    };
  });

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  const columnWidths = [
    { wch: 25 }, // Product Name
    { wch: 18 }, // Category
    { wch: 18 }, // Branch
    { wch: 12 }, // Quantity
    { wch: 18 }, // Cost Price
    { wch: 18 }, // Sell Price
    { wch: 25 }, // Total Cost Valuation
    { wch: 25 }, // Total Retail Valuation
    { wch: 22 }, // Profit Potential
    { wch: 18 }, // Damaged Quantity
    { wch: 22 }, // Damaged Valuation
  ];
  worksheet["!cols"] = columnWidths;

  XLSX.utils.book_append_sheet(workbook, worksheet, "Stock Report");
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Receivable Summary debtors to an Excel file
 */
export function exportReceivableSummaryToExcel(
  items: ReceivableDebtorItem[],
  filename: string = "receivable-summary.xlsx"
): void {
  const excelData = items.map((item) => ({
    "Party Name": item.name || "-",
    "Company Name": item.company_name || "-",
    Email: item.email || "-",
    Phone: item.phone || "-",
    "Outstanding Balance (Rs.)": Math.floor(item.balance),
    Status: (item.status || "active").charAt(0).toUpperCase() + (item.status || "active").slice(1),
  }));

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  const columnWidths = [
    { wch: 25 }, // Party Name
    { wch: 22 }, // Company Name
    { wch: 30 }, // Email
    { wch: 20 }, // Phone
    { wch: 25 }, // Outstanding Balance (Rs.)
    { wch: 12 }, // Status
  ];
  worksheet["!cols"] = columnWidths;

  XLSX.utils.book_append_sheet(workbook, worksheet, "Receivable Summary");
  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Profitability Report to an Excel file
 */
export function exportProfitabilityToExcel(
  data: ProfitabilityReportData,
  filename: string = "profitability-report.xlsx"
): void {
  const workbook = XLSX.utils.book_new();

  const s: any = data.summary || {};
  // Summary Sheet
  const summaryData = [
    ["Profitability Summary"],
    [],
    ["Metric", "Value"],
    ["Gross Sales (Invoices / Orders)", Math.round(s.grossSales ?? s.ordersRevenue ?? 0)],
    ["Less: Sales Discount", -Math.round(s.totalDiscounts || 0)],
    ["Less: Sales Returns", -Math.round(s.totalSaleReturns || 0)],
    ["Counter Sales", Math.round(s.counterSalesRevenue || 0)],
    ["Total Operating Income (Net Sales)", Math.round(s.totalRevenue || 0)],
    ["Gross COGS", Math.round(s.grossCOGS ?? s.totalCOGS ?? 0)],
    ["Less: Cost of Returned Goods", -Math.round(s.returnedCOGS || 0)],
    ["Net COGS", Math.round(s.totalCOGS || 0)],
    ["Gross Profit", Math.round(s.grossProfit || 0)],
    ["Total Operating Expenses", Math.round(s.totalExpenses || 0)],
    ["Operating / Net Profit", Math.round(s.operatingProfit ?? s.netProfit ?? 0)],
    ["Profit Margin (%)", (s.profitMargin || 0).toFixed(2)],
    ["Total Orders", s.totalOrders || 0],
    ["Total Returns", s.returnsCount || 0],
    ["Total Expense Items", s.totalExpenseItems || 0],
    ["Avg Order Value", Math.round(s.avgOrderValue || 0)],
    ["Avg Expense Value", Math.round(s.avgExpenseValue || 0)],
  ];

  const summaryWorksheet = XLSX.utils.aoa_to_sheet(summaryData);
  summaryWorksheet["!cols"] = [{ wch: 25 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(workbook, summaryWorksheet, "Summary");

  // Breakdown Sheet
  const breakdownExcelData = data.breakdown.map((item) => ({
    Category: item.category || "-",
    Revenue: Math.floor(item.revenue || 0),
    Orders: item.orders || 0,
    "Avg Value": Math.floor((item.revenue || 0) / (item.orders || 1)),
  }));

  if (breakdownExcelData.length > 0) {
    const breakdownWorksheet = XLSX.utils.json_to_sheet(breakdownExcelData);
    breakdownWorksheet["!cols"] = [
      { wch: 25 },
      { wch: 15 },
      { wch: 12 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(workbook, breakdownWorksheet, "Revenue Breakdown");
  }

  // Expenses Sheet
  const expensesExcelData = data.expenses.map((item) => ({
    Category: item.category || "-",
    Description: item.description || "-",
    Amount: Math.floor(item.amount || 0),
    Date: formatStatementDate(item.date),
    "Payment Method": item.paymentMethod || "-",
  }));

  if (expensesExcelData.length > 0) {
    const expensesWorksheet = XLSX.utils.json_to_sheet(expensesExcelData);
    expensesWorksheet["!cols"] = [
      { wch: 20 },
      { wch: 30 },
      { wch: 15 },
      { wch: 12 },
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(workbook, expensesWorksheet, "Expenses");
  }

  XLSX.writeFile(workbook, filename);
}


export function exportItemWiseSalesToExcel(
  items: ItemWiseSaleExportItem[],
  summary: ItemWiseSaleSummary,
  fromDate: string,
  toDate: string,
  filename: string = "item-wise-sales-report.xlsx"
): void {
  const workbook = XLSX.utils.book_new();

  // 1. Summary Sheet
  const summaryData = [
    ["Item Wise Sale Report Summary"],
    [`Period: ${fromDate} to ${toDate}`],
    [],
    ["Metric", "Value"],
    ["Total Products Sold (Count)", summary.totalProductsCount || 0],
    ["Total Units Sold (Quantity)", summary.totalItemsSold || 0],
    ["Total Gross Sales (Rs.)", Math.round(summary.totalGrossRevenue || 0)],
    ["Total Discounts Given (Rs.)", Math.round(summary.totalDiscountGiven || 0)],
    ["Total Returns (Rs.)", Math.round(summary.totalReturnedAmount || 0)],
    ["Total Net Revenue (Rs.)", Math.round(summary.totalNetRevenue || 0)],
    ["Total Gross Profit (Rs.)", Math.round(summary.totalProfitEarned || 0)],
    ["Profit Margin (%)", `${summary.overallProfitMargin || 0}%`],
  ];

  const summaryWorksheet = XLSX.utils.aoa_to_sheet(summaryData);
  summaryWorksheet["!cols"] = [{ wch: 30 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(workbook, summaryWorksheet, "Summary");

  // 2. Items Detail Sheet
  const itemsExcelData = items.map((item, index) => ({
    "Rank (#)": index + 1,
    "Item Name": item.productName || "-",
    SKU: item.sku || "-",
    Category: item.category || "-",
    "Qty Sold": item.totalQuantitySold || 0,
    Unit: getUomShortcut(item.uom) || "pcs",
    "Avg Sell Price (Rs.)": Math.round(item.avgSellingPrice || 0),
    "Gross Sales (Rs.)": Math.round(item.totalGrossAmount || 0),
    "Discount (Rs.)": Math.round(item.totalDiscount || 0),
    "Net Revenue (Rs.)": Math.round(item.totalRevenue || 0),
    "Cost / COGS (Rs.)": Math.round((item as any).totalCost || 0),
    "Profit (Rs.)": Math.round(item.totalProfit || 0),
    "Profit Margin (%)": `${item.profitMargin || 0}%`,
    "Current Stock": item.currentStock || 0,
  }));

  if (itemsExcelData.length > 0) {
    const itemsWorksheet = XLSX.utils.json_to_sheet(itemsExcelData);
    itemsWorksheet["!cols"] = [
      { wch: 10 },
      { wch: 30 },
      { wch: 15 },
      { wch: 20 },
      { wch: 12 },
      { wch: 10 },
      { wch: 20 },
      { wch: 18 },
      { wch: 15 },
      { wch: 18 },
      { wch: 15 },
      { wch: 18 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(workbook, itemsWorksheet, "Item Sales");
  }

  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Purchase Report to an Excel file with Summary and Bills sheets
 */
export function exportPurchaseReportToExcel(
  bills: PurchaseReportBill[],
  summary: PurchaseReportSummary,
  filename: string = `purchase-report-${getTodayHTMLDate()}.xlsx`
): void {
  const workbook = XLSX.utils.book_new();

  // 1. Summary Sheet
  const summaryData = [
    { Metric: "Total Purchases", Value: `Rs. ${Math.round(summary.totalPurchases || 0).toLocaleString()}` },
    { Metric: "Total Paid", Value: `Rs. ${Math.round(summary.totalPaid || 0).toLocaleString()}` },
    { Metric: "Balance Due (Outstanding)", Value: `Rs. ${Math.round(summary.totalBalanceDue || 0).toLocaleString()}` },
    { Metric: "Total Bills Count", Value: summary.totalBillsCount || 0 },
    { Metric: "Total Items Purchased", Value: summary.totalItemsPurchased || 0 },
    { Metric: "Average Bill Value", Value: `Rs. ${Math.round(summary.averageBillValue || 0).toLocaleString()}` },
    { Metric: "Fully Paid Bills", Value: summary.fullyPaidCount || 0 },
    { Metric: "Partially Paid Bills", Value: summary.partialCount || 0 },
    { Metric: "Unpaid Bills", Value: summary.unpaidCount || 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  summarySheet["!cols"] = [{ wch: 30 }, { wch: 25 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

  // 2. Bills Sheet
  const billsData = bills.map((bill, index) => ({
    "#": index + 1,
    "Bill #": bill.purchase_number || bill.bill_number || "-",
    Date: formatStatementDate(bill.bill_date || bill.created_at),
    "Party": bill.party_name || "-",
    Quantity: bill.total_quantity ?? bill.items?.reduce((s, i) => s + (Number(i.quantity) || 0), 0) ?? bill.items_count ?? 0,
    "Items List": bill.items?.map((i) => `${i.product_name} (${i.quantity})`).join(", ") || "-",
    "Total Amount (Rs.)": Math.round(bill.total_amount || 0),
    "Paid Amount (Rs.)": Math.round(bill.paid_amount || 0),
    "Balance Due (Rs.)": Math.round(bill.balance_due || 0),
    Status: bill.status.toUpperCase(),
    "Payment Method": bill.payment_method_name || "-",
    Note: bill.description || "-",
  }));

  const billsSheet = XLSX.utils.json_to_sheet(billsData);
  billsSheet["!cols"] = [
    { wch: 6 },  // #
    { wch: 18 }, // Bill #
    { wch: 14 }, // Date
    { wch: 24 }, // Party
    { wch: 12 }, // Quantity
    { wch: 35 }, // Items List
    { wch: 18 }, // Total
    { wch: 18 }, // Paid
    { wch: 18 }, // Balance
    { wch: 12 }, // Status
    { wch: 18 }, // Payment Method
    { wch: 25 }, // Note
  ];
  XLSX.utils.book_append_sheet(workbook, billsSheet, "Purchase Bills");

  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Sale Report to an Excel file with Summary and Invoices sheets
 */
export function exportSaleReportToExcel(
  invoices: SaleReportInvoice[],
  summary: SaleReportSummary,
  filename: string = `sale-report-${getTodayHTMLDate()}.xlsx`
): void {
  const workbook = XLSX.utils.book_new();

  // 1. Summary Sheet
  const summaryData = [
    { Metric: "Total Sales", Value: `Rs. ${Math.round(summary.totalSales || 0).toLocaleString()}` },
    { Metric: "Total Received", Value: `Rs. ${Math.round(summary.totalReceived || 0).toLocaleString()}` },
    { Metric: "Balance Due (Outstanding)", Value: `Rs. ${Math.round(summary.totalBalanceDue || 0).toLocaleString()}` },
    { Metric: "Total Sale Invoices Count", Value: summary.totalInvoicesCount || 0 },
    { Metric: "Total Items Sold", Value: summary.totalItemsSold || 0 },
    { Metric: "Average Sale Invoice Value", Value: `Rs. ${Math.round(summary.averageInvoiceValue || 0).toLocaleString()}` },
    { Metric: "Fully Paid Sale Invoices", Value: summary.fullyPaidCount || 0 },
    { Metric: "Partially Paid Sale Invoices", Value: summary.partialCount || 0 },
    { Metric: "Unpaid Sale Invoices", Value: summary.unpaidCount || 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  summarySheet["!cols"] = [{ wch: 30 }, { wch: 25 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

  // 2. Invoices Sheet
  const invoicesData = invoices.map((inv, index) => ({
    "#": index + 1,
    "Sale Invoice #": inv.invoice_number || "-",
    Date: formatStatementDate(inv.invoice_date || inv.created_at),
    "Party": inv.customer_name || "-",
    Quantity: inv.total_quantity ?? inv.items?.reduce((s, i) => s + (Number(i.quantity) || 0), 0) ?? inv.items_count ?? 0,
    "Items List": inv.items?.map((i) => `${i.product_name} (${i.quantity})`).join(", ") || "-",
    "Total Amount (Rs.)": Math.round(inv.total_amount || 0),
    "Received Amount (Rs.)": Math.round(inv.paid_amount || 0),
    "Balance Due (Rs.)": Math.round(inv.balance_due || 0),
    Status: inv.status.toUpperCase(),
    "Payment Method": inv.payment_method_name || "-",
    Note: inv.notes || "-",
  }));

  const invoicesSheet = XLSX.utils.json_to_sheet(invoicesData);
  invoicesSheet["!cols"] = [
    { wch: 6 },  // #
    { wch: 18 }, // Sale Invoice #
    { wch: 14 }, // Date
    { wch: 24 }, // Party
    { wch: 12 }, // Quantity
    { wch: 35 }, // Items List
    { wch: 18 }, // Total
    { wch: 18 }, // Received
    { wch: 18 }, // Balance
    { wch: 12 }, // Status
    { wch: 18 }, // Payment Method
    { wch: 25 }, // Note
  ];
  XLSX.utils.book_append_sheet(workbook, invoicesSheet, "Sale Invoices");

  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Party Wise Report to an Excel file with Summary and Party details
 */
export function exportPartyWiseReportToExcel(
  items: PartyWiseSummaryItem[],
  summary: PartyWiseReportSummary,
  filename: string = `party-wise-report-${getTodayHTMLDate()}.xlsx`
): void {
  const workbook = XLSX.utils.book_new();

  // 1. KPI Summary Sheet
  const summaryData = [
    { Metric: "Total Sales", Value: `Rs. ${Math.round(summary.totalSales || 0).toLocaleString()}` },
    { Metric: "Total Purchases", Value: `Rs. ${Math.round(summary.totalPurchases || 0).toLocaleString()}` },
    { Metric: "Total Received", Value: `Rs. ${Math.round(summary.totalReceived || 0).toLocaleString()}` },
    { Metric: "Total Paid", Value: `Rs. ${Math.round(summary.totalPaid || 0).toLocaleString()}` },
    { Metric: "Net Receivables (Parties Owe Us)", Value: `Rs. ${Math.round(summary.totalNetReceivable || 0).toLocaleString()}` },
    { Metric: "Net Payables (We Owe Parties)", Value: `Rs. ${Math.round(summary.totalNetPayable || 0).toLocaleString()}` },
    { Metric: "Total Parties Active", Value: summary.totalPartiesCount || 0 },
    { Metric: "Total Sale Invoices Count", Value: summary.totalInvoicesCount || 0 },
    { Metric: "Total Bills Count", Value: summary.totalBillsCount || 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  summarySheet["!cols"] = [{ wch: 35 }, { wch: 25 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Overall Summary");

  // 2. Party Breakdown Sheet
  const partiesData = items.map((p, index) => ({
    "#": index + 1,
    "Party Name": p.party_name,
    "Phone": p.party_phone || "-",
    "Party Type": p.party_type === "both" ? "Customer & Supplier" : p.party_type === "supplier" ? "Supplier" : "Customer",
    "Total Sales (Rs.)": Math.round(p.total_sales || 0),
    "Total Purchases (Rs.)": Math.round(p.total_purchases || 0),
    "Received (Rs.)": Math.round(p.total_received || 0),
    "Paid (Rs.)": Math.round(p.total_paid || 0),
    "Net Balance (Rs.)": Math.round(p.net_balance || 0),
    "Balance Status": p.net_balance > 0 ? "Receivable" : p.net_balance < 0 ? "Payable" : "Settled",
    "Sale Invoices Count": p.invoices_count || 0,
    "Bills Count": p.bills_count || 0,
    "Last Transaction Date": p.last_transaction_date ? formatStatementDate(p.last_transaction_date) : "-",
  }));

  const partiesSheet = XLSX.utils.json_to_sheet(partiesData);
  partiesSheet["!cols"] = [
    { wch: 6 },  // #
    { wch: 26 }, // Party Name
    { wch: 16 }, // Phone
    { wch: 20 }, // Party Type
    { wch: 18 }, // Total Sales
    { wch: 18 }, // Total Purchases
    { wch: 16 }, // Received
    { wch: 16 }, // Paid
    { wch: 18 }, // Net Balance
    { wch: 16 }, // Balance Status
    { wch: 14 }, // Sale Invoices Count
    { wch: 14 }, // Bills Count
    { wch: 20 }, // Last Transaction Date
  ];
  XLSX.utils.book_append_sheet(workbook, partiesSheet, "Parties Summary");

  XLSX.writeFile(workbook, filename);
}

/**
 * Exports Sale by Party or Purchase by Party to Excel (Vyapar style)
 */
export function exportPartyWiseByModeToExcel(
  items: PartyWiseRowItem[],
  summary: PartyWiseTabSummary,
  mode: "sales" | "purchases",
  filename?: string
): void {
  const isSale = mode === "sales";
  const title = isSale ? "Sale by Party" : "Purchase by Party";
  const defaultFilename = `${isSale ? "sale-by-party" : "purchase-by-party"}-${getTodayHTMLDate()}.xlsx`;

  const workbook = XLSX.utils.book_new();

  // Summary Sheet
  const summaryData = [
    { Metric: isSale ? "Total Sales" : "Total Purchases", Value: `Rs. ${Math.round(summary.totalAmount || 0).toLocaleString()}` },
    { Metric: isSale ? "Total Received" : "Total Paid", Value: `Rs. ${Math.round(summary.totalPaid || 0).toLocaleString()}` },
    { Metric: "Total Balance Due", Value: `Rs. ${Math.round(summary.totalBalanceDue || 0).toLocaleString()}` },
    { Metric: "Total Parties", Value: summary.totalPartiesCount || 0 },
    { Metric: isSale ? "Total Sale Invoices" : "Total Bills", Value: summary.totalTransactionsCount || 0 },
  ];
  const summarySheet = XLSX.utils.json_to_sheet(summaryData);
  summarySheet["!cols"] = [{ wch: 30 }, { wch: 25 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Summary");

  // Party Rows Sheet
  const data = items.map((item, index) => ({
    "#": index + 1,
    "Party Name": item.party_name,
    "Phone": item.party_phone || "-",
    [isSale ? "Total Sales (Rs.)" : "Total Purchases (Rs.)"]: Math.round(item.total_amount || 0),
    [isSale ? "Received (Rs.)" : "Paid (Rs.)"]: Math.round(item.paid_amount || 0),
    "Balance Due (Rs.)": Math.round(item.balance_due || 0),
    [isSale ? "Sale Invoices Count" : "Bills Count"]: item.transactions_count || 0,
    "Last Transaction Date": item.last_date ? formatStatementDate(item.last_date) : "-",
  }));

  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = [
    { wch: 6 },
    { wch: 26 },
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(workbook, sheet, title);

  XLSX.writeFile(workbook, filename || defaultFilename);
}

/**
 * Exports stock adjustment audit log to Excel
 */
export function exportStockAdjustmentsToExcel(
  adjustments: any[],
  filename: string = "stock-adjustments.xlsx"
): void {
  const workbook = XLSX.utils.book_new();

  const data = adjustments.map((adj, index) => ({
    "#": index + 1,
    "Ref #": adj.ref_no || "-",
    "Date & Time": formatStatementDateTime(adj.date || adj.created_at),
    "Item Name": adj.product_name || "-",
    "Stock Category": adj.stock_type === "damaged" ? "Damaged Stock" : "Available Stock",
    "Action": adj.action_type === "add" ? "Add Stock (+)" : "Reduce Stock (-)",
    "Adjusted Qty": adj.action_type === "add" ? `+${adj.quantity}` : `-${adj.quantity}`,
    "Cost Rate (Rs.)": Math.round((adj.cost_price || 0) * 100) / 100,
    "Total Value (Rs.)": Math.round(((adj.quantity || 0) * (adj.cost_price || 0)) * 100) / 100,
    "Reason": adj.reason || "-",
    "Notes": adj.notes || "-",
  }));

  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 24 },
    { wch: 26 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 24 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(workbook, sheet, "Stock Adjustments");

  XLSX.writeFile(workbook, filename);
}

/**
 * Exports complete item stock valuation ledger (WAC & FIFO history) to Excel
 */
export function exportStockValuationLedgerToExcel(
  productName: string,
  movements: any[],
  filename?: string,
  valuationMethod?: string
): void {
  const workbook = XLSX.utils.book_new();
  const isFifo = valuationMethod === "fifo";

  const data = movements.map((m, index) => {
    let typeName = m.type;
    if (m.type === "opening_stock") typeName = "Opening Stock";
    else if (m.type === "purchase") typeName = "Purchase Inward";
    else if (m.type === "sale") typeName = "Sale Outward";
    else if (m.type === "sale_return") typeName = "Sale Return Inward";
    else if (m.type === "purchase_return") typeName = "Purchase Return Outward";
    else if (m.type === "adjustment_add") typeName = "Stock Adjustment (+)";
    else if (m.type === "adjustment_reduce") typeName = "Stock Adjustment (-)";

    const qty = m.inwardQty > 0 ? m.inwardQty : m.outwardQty > 0 ? m.outwardQty : "-";
    const unitCost = m.inwardQty > 0 ? m.unitRate : m.outwardQty > 0 ? m.costPrice : "-";
    const totalCost =
      m.inwardQty > 0
        ? Math.round(m.inwardQty * (m.unitRate || 0) * 100) / 100
        : m.outwardQty > 0
        ? Math.round(m.outwardQty * (m.costPrice || 0) * 100) / 100
        : "-";

    if (isFifo) {
      return {
        "#": index + 1,
        "Date & Time": m.type === "opening_stock" ? formatStatementDate(m.date) : formatStatementDateTime(m.date),
        "Type": typeName,
        "Ref / Sale Invoice #": m.refNo || "-",
        "Party / Detail": m.partyName || "-",
        "Qty": qty,
        "Unit Cost (Rs.)": unitCost,
        "Total Cost (Rs.)": totalCost,
        "Balance Stock": m.balance,
        "Stock Valuation (Rs.)": m.runningValuation !== undefined ? m.runningValuation : 0,
        "FIFO Depletion Impact": m.wacFormula || "-",
      };
    }

    return {
      "#": index + 1,
      "Date & Time": m.type === "opening_stock" ? formatStatementDate(m.date) : formatStatementDateTime(m.date),
      "Type": typeName,
      "Ref / Sale Invoice #": m.refNo || "-",
      "Party / Detail": m.partyName || "-",
      "Qty": qty,
      "Unit Cost (Rs.)": unitCost,
      "Total Cost (Rs.)": totalCost,
      "Balance Stock": m.balance,
      "Effective WAC (Rs.)": m.effectiveWac !== undefined ? m.effectiveWac : m.costPrice,
      "Stock Valuation (Rs.)": m.runningValuation !== undefined ? m.runningValuation : Math.round(m.balance * (m.effectiveWac || 0) * 100) / 100,
      "Calculation Impact": m.wacFormula || "-",
    };
  });

  const sheet = XLSX.utils.json_to_sheet(data);
  sheet["!cols"] = isFifo
    ? [
        { wch: 6 },
        { wch: 22 },
        { wch: 22 },
        { wch: 20 },
        { wch: 24 },
        { wch: 14 },
        { wch: 18 },
        { wch: 18 },
        { wch: 15 },
        { wch: 22 },
        { wch: 36 },
      ]
    : [
        { wch: 6 },
        { wch: 22 },
        { wch: 22 },
        { wch: 20 },
        { wch: 24 },
        { wch: 14 },
        { wch: 18 },
        { wch: 18 },
        { wch: 15 },
        { wch: 20 },
        { wch: 22 },
        { wch: 36 },
      ];
  XLSX.utils.book_append_sheet(workbook, sheet, isFifo ? "FIFO Valuation Ledger" : "Valuation Ledger");

  const safeProdName = productName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  const prefix = isFifo ? "fifo-valuation" : "valuation-ledger";
  const finalFilename = filename || `${prefix}-${safeProdName}-${getTodayHTMLDate()}.xlsx`;
  XLSX.writeFile(workbook, finalFilename);
}
