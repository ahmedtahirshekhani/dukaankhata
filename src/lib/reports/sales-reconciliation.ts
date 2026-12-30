// src/lib/reports/sales-reconciliation.ts
// Single source of truth for reconciling Item-Wise Sales Report and Profitability Report (P&L).
// Ensures Gross Sales, Item & Invoice-Level Discounts, Sale Returns, COGS (and Return COGS reversal),
// and Gross Profit match 100% across both reports — including negative values for return-only periods.

import { getCollection, COLLECTIONS, toObjectId } from "@/lib/db/mongodb";
import { calculateProductDynamicSalesValuation } from "@/lib/inventory/valuation-engine";

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const round1 = (n: number): number => Math.round((Number(n) || 0) * 10) / 10;

export interface ReconciledProductItem {
  _id: string;
  productId: string;
  productName: string;
  sku: string;
  category: string;
  uom: string;
  currentStock: number;
  totalGrossQuantity: number;
  totalReturnedQuantity: number;
  totalQuantitySold: number; // Signed: grossQty - returnedQty (can be negative!)
  totalGrossAmount: number;
  totalItemDiscount: number;
  totalOrderDiscount: number;
  totalDiscount: number; // itemDiscount + proportionally allocated overallDiscount
  totalReturnedAmount: number;
  totalRevenue: number; // Signed Net Sales: gross - discount - returns (can be negative!)
  totalGrossCost: number;
  totalReturnedCost: number;
  totalCost: number; // Signed Net COGS: grossCost - returnedCost (can be negative!)
  totalProfit: number; // Signed Gross Profit: totalRevenue - totalCost (can be negative!)
  invoicesCount: number;
  returnsCount: number;
  minSellPrice: number;
  maxSellPrice: number;
  avgSellingPrice: number;
  avgCostPrice: number;
  profitMargin: number;
  batchSplits: any[];
}

export interface SalesReconciliationResult {
  items: ReconciledProductItem[];
  totals: {
    ordersCount: number;
    returnsCount: number;
    grossSales: number; // Sum of gross item sales (qty * price) + itemless order sales
    itemDiscounts: number;
    overallDiscounts: number;
    totalDiscounts: number; // itemDiscounts + overallDiscounts
    totalSaleReturns: number;
    totalReturnedUnits: number;
    shippingAndCharges: number; // Invoice shippingCharges + extra charges
    netOrderSales: number; // grossSales - totalDiscounts - totalSaleReturns (matches Item-Wise Net Sales!)
    grossCOGS: number;
    returnedCOGS: number;
    netCOGS: number; // grossCOGS - returnedCOGS (matches Item-Wise Net Cost!)
    grossProfit: number; // netOrderSales - netCOGS (matches Item-Wise Gross Profit!)
  };
  categoryBreakdown: Array<{
    category: string;
    revenue: number;
    orders: number;
  }>;
}

const NOT_DELETED_FILTER = {
  is_delete: { $nin: [1, true, "1"] },
  is_deleted: { $nin: [1, true, "1"] },
  isDelete: { $nin: [1, true, "1"] },
  isDeleted: { $ne: true },
  status: {
    $nin: ["cancelled", "deleted", "inactive", "Cancelled", "Deleted", "Inactive"],
  },
  deleted_at: null,
};

function buildOrderDateMatch(userIdObj: any, from: Date, to: Date) {
  return {
    user_id: userIdObj,
    ...NOT_DELETED_FILTER,
    $expr: {
      $let: {
        vars: {
          rawDate: {
            $ifNull: [
              "$sale_date",
              {
                $ifNull: [
                  "$saleDate",
                  {
                    $ifNull: [
                      "$invoice_date",
                      {
                        $ifNull: [
                          "$invoiceDate",
                          {
                            $ifNull: [
                              "$order_date",
                              { $ifNull: ["$date", "$created_at"] },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
        in: {
          $let: {
            vars: {
              parsedDate: {
                $convert: {
                  input: "$$rawDate",
                  to: "date",
                  onError: null,
                  onNull: null,
                },
              },
            },
            in: {
              $and: [
                { $ne: ["$$parsedDate", null] },
                { $gte: ["$$parsedDate", from] },
                { $lte: ["$$parsedDate", to] },
              ],
            },
          },
        },
      },
    },
  };
}

function buildSaleReturnDateMatch(userIdObj: any, from: Date, to: Date) {
  return {
    user_id: userIdObj,
    ...NOT_DELETED_FILTER,
    $expr: {
      $let: {
        vars: {
          rawDate: {
            $ifNull: ["$date", { $ifNull: ["$return_date", "$created_at"] }],
          },
        },
        in: {
          $let: {
            vars: {
              parsedDate: {
                $convert: {
                  input: "$$rawDate",
                  to: "date",
                  onError: null,
                  onNull: null,
                },
              },
            },
            in: {
              $and: [
                { $ne: ["$$parsedDate", null] },
                { $gte: ["$$parsedDate", from] },
                { $lte: ["$$parsedDate", to] },
              ],
            },
          },
        },
      },
    },
  };
}

/**
 * Computes fully reconciled sales, discounts, returns, dynamic COGS, COGS reversals,
 * and gross profit for both Item-Wise Sales Report and Profitability Report.
 */
export async function computeSalesReconciliation(options: {
  userId: string;
  from: Date;
  to: Date;
  syncDatabase?: boolean;
}): Promise<SalesReconciliationResult> {
  const { userId, from, to, syncDatabase = true } = options;
  const userObjId = toObjectId(userId);

  const [ordersCollection, saleReturnsCollection, productsCollection] = await Promise.all([
    getCollection(COLLECTIONS.ORDERS),
    getCollection(COLLECTIONS.SALE_RETURN_TRANSACTIONS),
    getCollection(COLLECTIONS.PRODUCTS),
  ]);

  const [orders, saleReturns, allProducts] = await Promise.all([
    ordersCollection.find(buildOrderDateMatch(userObjId, from, to)).toArray(),
    saleReturnsCollection.find(buildSaleReturnDateMatch(userObjId, from, to)).toArray(),
    productsCollection
      .find(
        { user_id: userObjId },
        {
          projection: {
            _id: 1,
            id: 1,
            name: 1,
            sku: 1,
            category: 1,
            unit_of_measurement: 1,
            uom: 1,
            quantity: 1,
            in_stock: 1,
            cost_price: 1,
            purchase_price: 1,
          },
        }
      )
      .toArray(),
  ]);

  const productMap = new Map<string, any>();
  for (const p of allProducts) {
    if (p._id) productMap.set(p._id.toString(), p);
    if (p.id) productMap.set(String(p.id), p);
  }

  type SoldAccum = {
    productId: string;
    fallbackName: string;
    fallbackSku: string;
    fallbackCategory: string;
    fallbackUom: string;
    grossQty: number;
    grossAmount: number;
    itemDiscount: number;
    orderDiscount: number;
    netOrderRevenue: number;
    storedCogs: number;
    invoicesSet: Set<string>;
    minSellPrice: number;
    maxSellPrice: number;
    batchSplits: any[];
  };

  const soldMap = new Map<string, SoldAccum>();

  let itemlessOrderRevenue = 0;
  let totalItemDiscounts = 0;
  let totalOverallDiscounts = 0;
  let totalShippingAndCharges = 0;

  // 1. Process all Orders (items + proportional invoice-level overallDiscount + shipping/charges)
  for (const order of orders) {
    const orderIdStr = order._id.toString();
    const orderItems = Array.isArray(order.items) ? order.items : [];

    // Extra non-item charges on the invoice
    const shipping = Number(order.shippingCharges) || 0;
    const extraCharges = Array.isArray(order.charges)
      ? order.charges.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0)
      : 0;
    totalShippingAndCharges += shipping + extraCharges;

    if (orderItems.length === 0) {
      const orderAmt = Number(order.total_amount) || 0;
      itemlessOrderRevenue += orderAmt;
      continue;
    }

    // First pass on order items to get subtotal after item-level discounts
    const parsedLines = orderItems.map((it: any) => {
      const rawPid = it.product_id ?? it.productId ?? it.id ?? it._id;
      const prodId = rawPid ? rawPid.toString() : "unknown";
      const qty = Number(it.quantity) || 0;
      const price = Number(it.price ?? it.sell_price) || 0;
      const gross = qty * price;
      const rawDisc = Number(it.discount) || 0;
      const discType = it.discountType || "value";
      const itemDisc =
        discType === "percentage" ? (gross * rawDisc) / 100 : rawDisc;
      const clampedItemDisc = Math.max(0, Math.min(itemDisc, gross));
      const afterItemDisc = Math.max(0, gross - clampedItemDisc);

      const storedUnitCost =
        Number(it.cost_price ?? it.purchase_price ?? it.costPrice ?? it.purchasePrice) || 0;
      const storedCogs =
        typeof it.total_cogs === "number" && !Number.isNaN(it.total_cogs)
          ? it.total_cogs
          : qty * storedUnitCost;

      return {
        raw: it,
        prodId,
        qty,
        price,
        gross,
        itemDisc: clampedItemDisc,
        afterItemDisc,
        storedCogs,
      };
    });

    const orderSubtotal = parsedLines.reduce((sum, l) => sum + l.afterItemDisc, 0);
    const rawOverallDisc = Number(order.overallDiscount) || 0;
    const effectiveOverallDisc = Math.max(0, Math.min(rawOverallDisc, orderSubtotal));
    totalOverallDiscounts += effectiveOverallDisc;

    for (const line of parsedLines) {
      const allocOverallDisc =
        orderSubtotal > 0
          ? (effectiveOverallDisc * line.afterItemDisc) / orderSubtotal
          : 0;
      const lineNetRevenue = line.afterItemDisc - allocOverallDisc;
      totalItemDiscounts += line.itemDisc;

      let acc = soldMap.get(line.prodId);
      if (!acc) {
        acc = {
          productId: line.prodId,
          fallbackName: line.raw.name || line.raw.product_name || "Unknown Item",
          fallbackSku: line.raw.sku || "",
          fallbackCategory: line.raw.category || "",
          fallbackUom: line.raw.unit_of_measurement || line.raw.uom || "pcs",
          grossQty: 0,
          grossAmount: 0,
          itemDiscount: 0,
          orderDiscount: 0,
          netOrderRevenue: 0,
          storedCogs: 0,
          invoicesSet: new Set<string>(),
          minSellPrice: line.price,
          maxSellPrice: line.price,
          batchSplits: [],
        };
        soldMap.set(line.prodId, acc);
      }

      acc.grossQty += line.qty;
      acc.grossAmount += line.gross;
      acc.itemDiscount += line.itemDisc;
      acc.orderDiscount += allocOverallDisc;
      acc.netOrderRevenue += lineNetRevenue;
      acc.storedCogs += line.storedCogs;
      acc.invoicesSet.add(orderIdStr);
      if (line.price < acc.minSellPrice) acc.minSellPrice = line.price;
      if (line.price > acc.maxSellPrice) acc.maxSellPrice = line.price;
      if (Array.isArray(line.raw.batch_splits) && line.raw.batch_splits.length > 0) {
        acc.batchSplits.push(...line.raw.batch_splits);
      }
    }
  }

  // 2. Dynamic Valuation COGS for all products sold in this period (matches Valuation Ledger)
  const soldProductIds = Array.from(soldMap.keys());
  const dynamicValuations = await Promise.all(
    soldProductIds.map(async (pId) => {
      try {
        const valResult = await calculateProductDynamicSalesValuation({
          userId,
          productId: pId,
          fromDate: from,
          toDate: to,
          syncDatabase,
        });
        return { productId: pId, valResult };
      } catch (e) {
        console.error(`Failed dynamic valuation for product ${pId}:`, e);
        return { productId: pId, valResult: null };
      }
    })
  );

  const dynamicValMap = new Map<string, any>();
  for (const dv of dynamicValuations) {
    if (dv.valResult) {
      dynamicValMap.set(dv.productId, dv.valResult);
    }
  }

  // Pre-compute grossCost per sold product so return fallback cost can use the exact sold unit cost if needed
  const soldGrossCostMap = new Map<string, number>();
  for (const [prodId, acc] of Array.from(soldMap.entries())) {
    const dynVal = dynamicValMap.get(prodId);
    const prodDoc = productMap.get(prodId);
    const liveCost = Number(prodDoc?.cost_price ?? prodDoc?.purchase_price) || 0;
    const grossCost =
      dynVal && dynVal.periodCogs > 0
        ? dynVal.periodCogs
        : acc.storedCogs > 0
        ? acc.storedCogs
        : acc.grossQty * liveCost;
    soldGrossCostMap.set(prodId, grossCost);
  }

  // 3. Process all Sale Returns (Revenue + COGS reversal)
  type ReturnAccum = {
    productId: string;
    fallbackName: string;
    returnedQty: number;
    returnedAmount: number;
    returnedCost: number;
    returnsSet: Set<string>;
  };

  const returnMap = new Map<string, ReturnAccum>();
  let itemlessReturnAmount = 0;

  for (const ret of saleReturns) {
    const retIdStr = ret._id.toString();
    const retItems = Array.isArray(ret.items) ? ret.items : [];

    if (retItems.length === 0) {
      const retAmt = Number(ret.total_amount ?? ret.payment_amount) || 0;
      itemlessReturnAmount += retAmt;
      continue;
    }

    for (const it of retItems) {
      const rawPid = it.productId ?? it.product_id ?? it.id;
      const prodId = rawPid ? rawPid.toString() : "unknown";
      const retQty = Number(it.quantity) || 0;
      if (retQty <= 0) continue;

      const retRate = Number(it.rate) || 0;
      const retAmt = Number(it.amount) || retQty * retRate;

      // Resolve returned unit cost:
      // 1. Saved return costPrice/cost_price (exact rate returned to stock in Valuation Ledger)
      // 2. Period's sold average unit cost for this product (if sold in same period)
      // 3. Product master's current cost_price / purchase_price
      const savedRetCost = Number(it.costPrice ?? it.cost_price) || 0;
      const soldAcc = soldMap.get(prodId);
      const soldGrossCost = soldGrossCostMap.get(prodId) || 0;
      const periodSoldUnitCost =
        soldAcc && soldAcc.grossQty > 0 && soldGrossCost > 0
          ? soldGrossCost / soldAcc.grossQty
          : 0;
      const prodDoc = productMap.get(prodId);
      const liveCost = Number(prodDoc?.cost_price ?? prodDoc?.purchase_price) || 0;

      const unitRetCost =
        savedRetCost > 0
          ? savedRetCost
          : periodSoldUnitCost > 0
          ? periodSoldUnitCost
          : liveCost;
      const retCost = retQty * unitRetCost;

      let acc = returnMap.get(prodId);
      if (!acc) {
        acc = {
          productId: prodId,
          fallbackName: it.itemName || it.name || it.product_name || "Unknown Item",
          returnedQty: 0,
          returnedAmount: 0,
          returnedCost: 0,
          returnsSet: new Set<string>(),
        };
        returnMap.set(prodId, acc);
      }

      acc.returnedQty += retQty;
      acc.returnedAmount += retAmt;
      acc.returnedCost += retCost;
      acc.returnsSet.add(retIdStr);
    }
  }

  // 4. Merge Sold + Returned products with SIGNED accounting values (never clamped to 0!)
  const allProductIds = new Set<string>([
    ...Array.from(soldMap.keys()),
    ...Array.from(returnMap.keys()),
  ]);

  const reconciledItems: ReconciledProductItem[] = [];
  const categoryMap = new Map<string, { category: string; revenue: number; orders: number }>();

  let sumGrossSales = itemlessOrderRevenue;
  let sumDiscounts = 0;
  let sumReturns = itemlessReturnAmount;
  let sumReturnedUnits = 0;
  let sumGrossCOGS = 0;
  let sumReturnedCOGS = 0;

  for (const prodId of Array.from(allProductIds)) {
    const sold = soldMap.get(prodId);
    const ret = returnMap.get(prodId);
    const prodDoc = productMap.get(prodId);

    const productName =
      prodDoc?.name || sold?.fallbackName || ret?.fallbackName || "Unknown Item";
    const sku = prodDoc?.sku || sold?.fallbackSku || "-";
    const category =
      prodDoc?.category || sold?.fallbackCategory || "Uncategorized";
    const uom =
      prodDoc?.unit_of_measurement || prodDoc?.uom || sold?.fallbackUom || "pcs";
    const currentStock = Number(prodDoc?.quantity ?? prodDoc?.in_stock) || 0;
    const liveCost = Number(prodDoc?.cost_price ?? prodDoc?.purchase_price) || 0;

    const grossQty = sold?.grossQty || 0;
    const returnedQty = ret?.returnedQty || 0;
    const netQty = grossQty - returnedQty; // Signed!

    const grossAmount = sold?.grossAmount || 0;
    const itemDisc = sold?.itemDiscount || 0;
    const orderDisc = sold?.orderDiscount || 0;
    const totalDisc = itemDisc + orderDisc;
    const returnedAmount = ret?.returnedAmount || 0;
    const netRevenue = grossAmount - totalDisc - returnedAmount; // Signed!

    const grossCost = sold ? (soldGrossCostMap.get(prodId) || 0) : 0;
    const returnedCost = ret?.returnedCost || 0;
    const netCost = grossCost - returnedCost; // Signed!
    const netProfit = netRevenue - netCost; // Signed!

    const avgSellingPrice =
      netQty > 0
        ? round2(netRevenue / netQty)
        : grossQty > 0
        ? round2((grossAmount - totalDisc) / grossQty)
        : returnedQty > 0
        ? round2(returnedAmount / returnedQty)
        : 0;

    const avgCostPrice =
      grossQty > 0
        ? round2(grossCost / grossQty)
        : returnedQty > 0
        ? round2(returnedCost / returnedQty)
        : round2(liveCost);

    // Profit margin only meaningful when netRevenue > 0 (avoids misleading positive % on negative/negative)
    const profitMargin =
      netRevenue > 0 ? round1((netProfit / netRevenue) * 100) : 0;

    sumGrossSales += grossAmount;
    sumDiscounts += totalDisc;
    sumReturns += returnedAmount;
    sumReturnedUnits += returnedQty;
    sumGrossCOGS += grossCost;
    sumReturnedCOGS += returnedCost;

    const catEntry = categoryMap.get(category) || {
      category,
      revenue: 0,
      orders: 0,
    };
    catEntry.revenue += netRevenue;
    catEntry.orders += sold?.invoicesSet.size || 0;
    categoryMap.set(category, catEntry);

    reconciledItems.push({
      _id: prodId,
      productId: prodId,
      productName,
      sku,
      category,
      uom,
      currentStock,
      totalGrossQuantity: round2(grossQty),
      totalReturnedQuantity: round2(returnedQty),
      totalQuantitySold: round2(netQty),
      totalGrossAmount: round2(grossAmount),
      totalItemDiscount: round2(itemDisc),
      totalOrderDiscount: round2(orderDisc),
      totalDiscount: round2(totalDisc),
      totalReturnedAmount: round2(returnedAmount),
      totalRevenue: round2(netRevenue),
      totalGrossCost: round2(grossCost),
      totalReturnedCost: round2(returnedCost),
      totalCost: round2(netCost),
      totalProfit: round2(netProfit),
      invoicesCount: sold?.invoicesSet.size || 0,
      returnsCount: ret?.returnsSet.size || 0,
      minSellPrice: round2(sold?.minSellPrice || 0),
      maxSellPrice: round2(sold?.maxSellPrice || 0),
      avgSellingPrice,
      avgCostPrice,
      profitMargin,
      batchSplits: sold?.batchSplits || [],
    });
  }

  const grossSales = round2(sumGrossSales);
  const totalDiscounts = round2(sumDiscounts);
  const totalSaleReturns = round2(sumReturns);
  const netOrderSales = round2(grossSales - totalDiscounts - totalSaleReturns);
  const grossCOGS = round2(sumGrossCOGS);
  const returnedCOGS = round2(sumReturnedCOGS);
  const netCOGS = round2(grossCOGS - returnedCOGS);
  const grossProfit = round2(netOrderSales - netCOGS);

  const categoryBreakdown = Array.from(categoryMap.values())
    .map((c) => ({
      ...c,
      revenue: round2(c.revenue),
    }))
    .sort((a, b) => b.revenue - a.revenue);

  return {
    items: reconciledItems,
    totals: {
      ordersCount: orders.length,
      returnsCount: saleReturns.length,
      grossSales,
      itemDiscounts: round2(totalItemDiscounts),
      overallDiscounts: round2(totalOverallDiscounts),
      totalDiscounts,
      totalSaleReturns,
      totalReturnedUnits: round2(sumReturnedUnits),
      shippingAndCharges: round2(totalShippingAndCharges),
      netOrderSales,
      grossCOGS,
      returnedCOGS,
      netCOGS,
      grossProfit,
    },
    categoryBreakdown,
  };
}
