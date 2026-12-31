// src/app/[locale]/api/reports/profitability/route.ts

import { getCollection, COLLECTIONS, toObjectId, updateUserLastActivity } from "@/lib/db/mongodb";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { requirePermission } from "@/lib/auth/rbac";
import { parsePKTDateBoundary } from "@/lib/date-utils";
import { computeSalesReconciliation } from "@/lib/reports/sales-reconciliation";

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export async function GET(request: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("reports.view_profitability");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(request.url);
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const page = parseInt(searchParams.get("page") || "1");
    const limitParam = searchParams.get("limit");
    const limit = limitParam === "-1" ? 0 : parseInt(limitParam || "10");

    // Validate dates
    if (!fromDate || !toDate) {
      return NextResponse.json(
        { error: "fromDate and toDate are required" },
        { status: 400 }
      );
    }

    const from = parsePKTDateBoundary(fromDate, false);
    const to = parsePKTDateBoundary(toDate, true);

    if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return NextResponse.json(
        { error: "Invalid date range" },
        { status: 400 }
      );
    }

    const userId = toObjectId(user.id);
    const [expensesCollection, transactionsCollection] = await Promise.all([
      getCollection(COLLECTIONS.EXPENSES),
      getCollection(COLLECTIONS.TRANSACTIONS),
    ]);

    const notDeletedFilter: any = {
      is_delete: { $nin: [1, true, "1"] },
      is_deleted: { $nin: [1, true, "1"] },
      isDelete: { $nin: [1, true, "1"] },
      isDeleted: { $ne: true },
      deleted_at: null,
    };

    const dateExprMatch = {
      $expr: {
        $let: {
          vars: {
            rawDate: { $ifNull: ["$date", "$created_at"] },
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

    // Counter Sales Query for Income Transactions linked to products
    const counterSalesQuery: any = {
      user_id: userId,
      ...notDeletedFilter,
      type: "income",
      productId: { $exists: true, $nin: ["0", null] },
      ...dateExprMatch,
    };

    const counterSalesPipeline = [
      { $match: counterSalesQuery },
      {
        $lookup: {
          from: "products",
          localField: "productId",
          foreignField: "_id",
          as: "product_info",
        },
      },
      {
        $addFields: {
          product_cost: { $arrayElemAt: ["$product_info.cost_price", 0] },
        },
      },
      {
        $group: {
          _id: null,
          totalRevenue: {
            $sum: { $convert: { input: "$amount", to: "double", onError: 0, onNull: 0 } },
          },
          totalCOGS: {
            $sum: {
              $multiply: [
                {
                  $convert: {
                    input: { $ifNull: ["$quantity", 0] },
                    to: "double",
                    onError: 0,
                    onNull: 0,
                  },
                },
                {
                  $convert: {
                    input: { $ifNull: ["$product_cost", 0] },
                    to: "double",
                    onError: 0,
                    onNull: 0,
                  },
                },
              ],
            },
          },
          totalOrders: { $sum: 1 },
          avgOrderValue: {
            $avg: { $convert: { input: "$amount", to: "double", onError: 0, onNull: 0 } },
          },
        },
      },
    ];

    const counterSalesCategoryPipeline = [
      { $match: counterSalesQuery },
      {
        $lookup: {
          from: "products",
          localField: "productId",
          foreignField: "_id",
          as: "product_info",
        },
      },
      {
        $addFields: {
          category: { $arrayElemAt: ["$product_info.category", 0] },
        },
      },
      {
        $group: {
          _id: { $ifNull: ["$category", "Uncategorized"] },
          categoryRevenue: {
            $sum: { $convert: { input: "$amount", to: "double", onError: 0, onNull: 0 } },
          },
          categoryOrders: { $sum: 1 },
        },
      },
    ];

    // Operating Expenses query (PKT date range on date ?? created_at)
    const expensesQuery: any = {
      user_id: userId,
      ...notDeletedFilter,
      ...dateExprMatch,
    };

    const expensePipeline = [
      { $match: expensesQuery },
      {
        $group: {
          _id: null,
          totalExpenses: { $sum: "$amount" },
          totalExpenseItems: { $sum: 1 },
          avgExpenseValue: { $avg: "$amount" },
        },
      },
    ];

    const expensesByCategoryPipeline = [
      { $match: expensesQuery },
      {
        $group: {
          _id: { $ifNull: ["$category", "Uncategorized"] },
          totalAmount: { $sum: "$amount" },
        },
      },
      { $sort: { totalAmount: -1 } },
    ];

    // Fetch reconciled sales/returns/COGS in parallel with counter sales & operating expenses
    const [
      reconciled,
      counterSalesResult,
      expensesResult,
      expensesByCategoryResult,
      counterSalesCategoryBreakdown,
    ] = await Promise.all([
      computeSalesReconciliation({
        userId: user.id,
        from,
        to,
        syncDatabase: true,
      }),
      transactionsCollection.aggregate(counterSalesPipeline).toArray(),
      expensesCollection.aggregate(expensePipeline).toArray(),
      expensesCollection.aggregate(expensesByCategoryPipeline).toArray(),
      transactionsCollection.aggregate(counterSalesCategoryPipeline).toArray(),
    ]);

    const csData = counterSalesResult[0] || {
      totalRevenue: 0,
      totalCOGS: 0,
      totalOrders: 0,
      avgOrderValue: 0,
    };

    const expensesData = expensesResult[0] || {
      totalExpenses: 0,
      totalExpenseItems: 0,
      avgExpenseValue: 0,
    };

    // Reconciled P&L figures
    const grossSales = reconciled.totals.grossSales;
    const itemDiscounts = reconciled.totals.itemDiscounts;
    const overallDiscounts = reconciled.totals.overallDiscounts;
    const totalDiscounts = reconciled.totals.totalDiscounts;
    const totalSaleReturns = reconciled.totals.totalSaleReturns;
    const returnsCount = reconciled.totals.returnsCount;
    const shippingAndCharges = reconciled.totals.shippingAndCharges;
    const ordersRevenue = reconciled.totals.netOrderSales; // Gross - Discounts - Returns
    const counterSalesRevenue = round2(Number(csData.totalRevenue) || 0);

    const totalRevenue = round2(ordersRevenue + shippingAndCharges + counterSalesRevenue);

    const csCOGS = round2(Number(csData.totalCOGS) || 0);
    const grossCOGS = round2(reconciled.totals.grossCOGS + csCOGS);
    const returnedCOGS = reconciled.totals.returnedCOGS;
    const totalCOGS = round2(reconciled.totals.netCOGS + csCOGS);

    const grossProfit = round2(totalRevenue - totalCOGS);

    const totalExpenses = round2(Number(expensesData.totalExpenses) || 0);
    const operatingProfit = round2(grossProfit - totalExpenses);

    const profitMargin =
      totalRevenue > 0
        ? Math.round((operatingProfit / totalRevenue) * 100 * 100) / 100
        : 0;

    const totalOrders = reconciled.totals.ordersCount + (Number(csData.totalOrders) || 0);
    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    // Expenses by Category formatting
    const expensesByCategory = expensesByCategoryResult.map((item: any) => ({
      category: item._id,
      amount: round2(item.totalAmount || 0),
    }));

    // Merge Category Breakdown
    const combinedCategories: Record<string, any> = {};

    reconciled.categoryBreakdown.forEach((item) => {
      const cat = item.category || "Uncategorized";
      combinedCategories[cat] = {
        category: cat,
        revenue: item.revenue || 0,
        orders: item.orders || 0,
      };
    });

    counterSalesCategoryBreakdown.forEach((item: any) => {
      const cat = item._id || "Uncategorized";
      if (!combinedCategories[cat]) {
        combinedCategories[cat] = { category: cat, revenue: 0, orders: 0 };
      }
      combinedCategories[cat].revenue = round2(
        combinedCategories[cat].revenue + (item.categoryRevenue || 0)
      );
      combinedCategories[cat].orders += item.categoryOrders || 0;
    });

    const breakdown = Object.values(combinedCategories).sort(
      (a: any, b: any) => b.revenue - a.revenue
    );

    // Get top expenses (paginated)
    const skip = limit > 0 ? (page - 1) * limit : 0;
    const topExpensesCursor = expensesCollection
      .find(expensesQuery)
      .sort({ amount: -1 });

    if (limit > 0) {
      topExpensesCursor.skip(skip).limit(limit);
    }

    const [expenseItems, totalExpenseCount] = await Promise.all([
      topExpensesCursor.toArray(),
      expensesCollection.countDocuments(expensesQuery),
    ]);
    const totalPages = limit > 0 ? Math.ceil(totalExpenseCount / limit) : 1;

    const expenses = expenseItems.map((expense: any) => ({
      id: expense._id.toString(),
      category: expense.category || "Uncategorized",
      description: expense.description || expense.item_name || "-",
      amount: expense.amount || 0,
      date: expense.date || expense.created_at || new Date(),
      paymentMethod: expense.payment_method || "-",
    }));

    const summary = {
      grossSales,
      itemDiscounts,
      overallDiscounts,
      totalDiscounts,
      totalSaleReturns,
      returnsCount,
      shippingAndCharges,
      ordersRevenue,
      counterSalesRevenue,
      totalRevenue,
      grossCOGS,
      returnedCOGS,
      totalCOGS,
      grossProfit,
      totalExpenses,
      operatingProfit,
      netProfit: operatingProfit,
      profitMargin,
      totalOrders,
      totalExpenseItems: expensesData.totalExpenseItems || 0,
      avgOrderValue: Math.round(avgOrderValue || 0),
      avgExpenseValue: Math.round(expensesData.avgExpenseValue || 0),
    };

    await updateUserLastActivity();

    return NextResponse.json({
      summary,
      breakdown,
      expenses,
      expensesByCategory,
      pagination: {
        currentPage: page,
        pageSize: limit > 0 ? limit : totalExpenseCount,
        totalCount: totalExpenseCount,
        totalPages,
      },
    });
  } catch (error) {
    console.error("Error fetching profitability report:", error);
    return NextResponse.json(
      { error: "Failed to fetch profitability report" },
      { status: 500 }
    );
  }
}
