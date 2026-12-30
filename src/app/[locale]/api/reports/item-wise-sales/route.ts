// src/app/[locale]/api/reports/item-wise-sales/route.ts

import { updateUserLastActivity } from "@/lib/db/mongodb";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { requirePermission } from "@/lib/auth/rbac";
import { parsePKTDateBoundary } from "@/lib/date-utils";
import { computeSalesReconciliation } from "@/lib/reports/sales-reconciliation";

export async function GET(request: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // RBAC Permission Check
    const authCheck = await requirePermission("reports.view_item_wise_sales");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(request.url);
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const page = parseInt(searchParams.get("page") || "1");
    const limitParam = searchParams.get("limit");
    const limit = limitParam === "-1" ? 0 : parseInt(limitParam || "10");
    const search = searchParams.get("search")?.trim() || "";
    const category = searchParams.get("category") || "all";
    const sortBy = searchParams.get("sortBy") || "totalRevenue";
    const sortOrder = searchParams.get("sortOrder") === "asc" ? 1 : -1;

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

    // Use shared reconciliation engine so Item-Wise Sales Report and Profitability Report match 100%
    const reconciled = await computeSalesReconciliation({
      userId: user.id,
      from,
      to,
      syncDatabase: true,
    });

    let allMatchingItems = [...reconciled.items];

    // Filter by Category if specified
    if (category && category !== "all") {
      const catRegex = new RegExp(`^${category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
      allMatchingItems = allMatchingItems.filter((item) => catRegex.test(item.category));
    }

    // Filter by Search term if specified
    if (search) {
      const searchRegex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      allMatchingItems = allMatchingItems.filter(
        (item) =>
          searchRegex.test(item.productName) ||
          searchRegex.test(item.sku) ||
          searchRegex.test(item.category)
      );
    }

    // Sort items
    allMatchingItems.sort((a: any, b: any) => {
      const valA = a[sortBy] ?? 0;
      const valB = b[sortBy] ?? 0;
      if (typeof valA === "string") {
        return sortOrder === 1 ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortOrder === 1 ? valA - valB : valB - valA;
    });

    // Calculate Summary Statistics (signed — negative allowed when returns exceed sales / return-only period)
    let totalItemsSold = 0;
    let totalGrossRevenue = 0;
    let totalDiscountGiven = 0;
    let totalNetRevenue = 0;
    let totalCostSum = 0;
    let totalProfitEarned = 0;
    let totalReturnedUnits = 0;
    let totalReturnedAmount = 0;
    let topSellingItem: any = null;
    let topRevenueItem: any = null;

    if (allMatchingItems.length > 0) {
      for (const item of allMatchingItems) {
        totalItemsSold += item.totalQuantitySold || 0;
        totalGrossRevenue += item.totalGrossAmount || 0;
        totalDiscountGiven += item.totalDiscount || 0;
        totalNetRevenue += item.totalRevenue || 0;
        totalCostSum += item.totalCost || 0;
        totalProfitEarned += item.totalProfit || 0;
        totalReturnedUnits += item.totalReturnedQuantity || 0;
        totalReturnedAmount += item.totalReturnedAmount || 0;
      }

      const positiveQtyItems = allMatchingItems.filter((i) => i.totalQuantitySold > 0);
      const positiveRevItems = allMatchingItems.filter((i) => i.totalRevenue > 0);

      topSellingItem =
        [...positiveQtyItems].sort((a, b) => b.totalQuantitySold - a.totalQuantitySold)[0] || null;
      topRevenueItem =
        [...positiveRevItems].sort((a, b) => b.totalRevenue - a.totalRevenue)[0] || null;
    }

    const totalCount = allMatchingItems.length;
    const totalPages = limit > 0 ? Math.ceil(totalCount / limit) : 1;
    const skip = limit > 0 ? (page - 1) * limit : 0;

    const paginatedItems =
      limit > 0 ? allMatchingItems.slice(skip, skip + limit) : allMatchingItems;

    await updateUserLastActivity();

    return NextResponse.json({
      items: paginatedItems,
      summary: {
        totalProductsCount: totalCount,
        totalItemsSold: Math.round(totalItemsSold * 100) / 100,
        totalGrossRevenue: Math.round(totalGrossRevenue * 100) / 100,
        totalDiscountGiven: Math.round(totalDiscountGiven * 100) / 100,
        totalReturnedUnits: Math.round(totalReturnedUnits * 100) / 100,
        totalReturnedAmount: Math.round(totalReturnedAmount * 100) / 100,
        totalNetRevenue: Math.round(totalNetRevenue * 100) / 100,
        totalCost: Math.round(totalCostSum * 100) / 100,
        totalProfitEarned: Math.round(totalProfitEarned * 100) / 100,
        overallProfitMargin:
          totalNetRevenue > 0
            ? Math.round((totalProfitEarned / totalNetRevenue) * 1000) / 10
            : 0,
        topSellingItem: topSellingItem
          ? {
              name: topSellingItem.productName,
              quantity: topSellingItem.totalQuantitySold,
              revenue: topSellingItem.totalRevenue,
              uom: topSellingItem.uom,
            }
          : null,
        topRevenueItem: topRevenueItem
          ? {
              name: topRevenueItem.productName,
              quantity: topRevenueItem.totalQuantitySold,
              revenue: topRevenueItem.totalRevenue,
              uom: topRevenueItem.uom,
            }
          : null,
      },
      pagination: {
        page,
        limit,
        totalCount,
        totalPages,
      },
    });
  } catch (error: any) {
    console.error("Failed to generate Item Wise Sale Report:", error);
    return NextResponse.json(
      { error: "Internal Server Error", message: error.message },
      { status: 500 }
    );
  }
}
