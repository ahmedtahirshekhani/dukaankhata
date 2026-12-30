// src/types/item-wise-sales.ts

export interface ItemSaleRecord {
  _id: string;
  productId: string;
  productName: string;
  sku: string;
  category: string;
  uom: string;
  currentStock: number;
  totalQuantitySold: number; // Net Quantity Sold
  totalGrossQuantity?: number; // Gross Quantity Sold before returns
  totalReturnedQuantity?: number; // Quantity Returned
  totalReturnedAmount?: number; // Total Return Value
  totalGrossAmount: number;
  totalItemDiscount?: number;
  totalOrderDiscount?: number;
  totalDiscount: number;
  totalRevenue: number; // Net Revenue
  totalCost: number; // Net Cost
  totalProfit: number; // Net Profit
  invoicesCount: number;
  minSellPrice: number;
  maxSellPrice: number;
  avgSellingPrice: number;
  avgCostPrice?: number;
  profitMargin: number;
  batchSplits?: Array<{
    batch_id?: any;
    batch_number?: string;
    quantity?: number;
    cost_price?: number;
    total_cost?: number;
  }>;
}

export interface ItemWiseSaleSummary {
  totalProductsCount: number;
  totalItemsSold: number; // Net Items Sold
  totalReturnedUnits?: number; // Total Returned Units
  totalReturnedAmount?: number; // Total Returned Amount
  totalGrossRevenue: number;
  totalDiscountGiven: number;
  totalNetRevenue: number;
  totalCost?: number;
  totalProfitEarned: number;
  overallProfitMargin: number;
  topSellingItem?: {
    name: string;
    quantity: number;
    revenue: number;
  } | null;
  topRevenueItem?: {
    name: string;
    quantity: number;
    revenue: number;
  } | null;
}

export interface ItemWiseSalePagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export interface ItemWiseSaleApiResponse {
  items: ItemSaleRecord[];
  summary: ItemWiseSaleSummary;
  pagination: ItemWiseSalePagination;
}

export interface ItemWiseSaleExportItem {
  productName: string;
  sku: string;
  category: string;
  totalQuantitySold: number;
  uom?: string;
  avgSellingPrice: number;
  totalGrossAmount: number;
  totalItemDiscount?: number;
  totalOrderDiscount?: number;
  totalDiscount: number;
  totalRevenue: number;
  totalProfit: number;
  profitMargin: number;
  currentStock: number;
}

