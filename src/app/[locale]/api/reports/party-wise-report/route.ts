// src/app/[locale]/api/reports/party-wise-report/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getCollection, COLLECTIONS, toObjectId, isValidObjectId } from "@/lib/db/mongodb";
import { getCurrentUser } from "@/lib/auth/utils";
import { requirePermission } from "@/lib/auth/rbac";
import { parsePKTDateBoundary } from "@/lib/date-utils";
import { formatPaymentMethodNames } from "@/lib/payment-methods/payment-splits";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDateBoundary(dateStr: string | null | undefined, isEnd: boolean = false): Date | null {
  return parsePKTDateBoundary(dateStr, isEnd);
}

function buildDateExpr(from: Date | null, to: Date | null, dateFieldList: string[]) {
  if (!from && !to) return null;

  let rawDateExpr: any = `$${dateFieldList[dateFieldList.length - 1]}`;
  for (let i = dateFieldList.length - 2; i >= 0; i--) {
    rawDateExpr = { $ifNull: [`$${dateFieldList[i]}`, rawDateExpr] };
  }

  const conditions: any[] = [{ $ne: ["$$parsedDate", null] }];
  if (from) conditions.push({ $gte: ["$$parsedDate", from] });
  if (to) conditions.push({ $lte: ["$$parsedDate", to] });

  return {
    $expr: {
      $let: {
        vars: {
          rawDate: rawDateExpr,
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
              $and: conditions,
            },
          },
        },
      },
    },
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("reports.view_party_wise_sale_purchase_report");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") || "sales"; // "sales" (Sale by Party) | "purchases" (Purchase by Party)
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");
    const partyId = searchParams.get("partyId");
    const search = searchParams.get("search")?.trim() || "";
    const minAmount = searchParams.get("minAmount");
    const maxAmount = searchParams.get("maxAmount");
    const sortBy = searchParams.get("sortBy") || "total_amount";
    const sortOrder = (searchParams.get("sortOrder") as "asc" | "desc") || "desc";
    const detailsPartyId = searchParams.get("detailsPartyId"); // If set, return that party's individual transactions
    const page = parseInt(searchParams.get("page") || "1");
    const limitParam = searchParams.get("limit");
    const limit = limitParam === "-1" ? 0 : parseInt(limitParam || "10");
    const skip = limit > 0 ? (page - 1) * limit : 0;

    const userObjId = toObjectId(user.id);
    const ordersCollection = await getCollection(COLLECTIONS.ORDERS);
    const purchaseBillsCollection = await getCollection(COLLECTIONS.PURCHASE_BILLS);
    const customersCollection = await getCollection(COLLECTIONS.CUSTOMERS);
    const paymentMethodsCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);

    // Fetch user payment methods map for name resolution
    const paymentMethods = await paymentMethodsCollection
      .find({ user_id: userObjId })
      .project({ _id: 1, bank_name: 1, account_title: 1 })
      .toArray();

    const paymentMethodMap = new Map<string, string>();
    paymentMethods.forEach((pm) => {
      paymentMethodMap.set(pm._id.toString(), pm.bank_name || pm.account_title);
    });

    // --- DRILLDOWN DETAILS FOR A SINGLE PARTY ---
    if (detailsPartyId !== null) {
      const isWalkIn = !detailsPartyId || detailsPartyId === "walk-in" || detailsPartyId === "null" || detailsPartyId === "undefined" || detailsPartyId.trim() === "";
      const partyObjId = !isWalkIn && isValidObjectId(detailsPartyId) ? toObjectId(detailsPartyId) : null;

      if (mode === "sales") {
        const orderMatch: any = {
          user_id: userObjId,
          is_delete: { $nin: [1, true, "1"] },
          is_deleted: { $nin: [1, true, "1"] },
          isDelete: { $nin: [1, true, "1"] },
          isDeleted: { $ne: true },
          status: { $nin: ["cancelled", "deleted", "inactive", "Cancelled", "Deleted", "Inactive"] },
        };

        if (isWalkIn) {
          orderMatch.$or = [
            { customer_id: null },
            { customer_id: "" },
            { customer_id: { $exists: false } },
            { party_id: null },
            { party_id: "" },
            { party_id: { $exists: false } },
          ];
        } else {
          orderMatch.$or = [
            { customer_id: detailsPartyId },
            ...(partyObjId ? [{ customer_id: partyObjId }] : []),
            { "customer._id": detailsPartyId },
            ...(partyObjId ? [{ "customer._id": partyObjId }] : []),
            { party_id: detailsPartyId },
            ...(partyObjId ? [{ party_id: partyObjId }] : []),
            { "customer.id": detailsPartyId },
          ];
        }

        const from = parseDateBoundary(fromDate, false);
        const to = parseDateBoundary(toDate, true);
        const dateExpr = buildDateExpr(from, to, [
          "sale_date",
          "saleDate",
          "invoice_date",
          "invoiceDate",
          "order_date",
          "date",
          "created_at",
        ]);
        if (dateExpr) {
          orderMatch.$and = orderMatch.$and || [];
          orderMatch.$and.push(dateExpr);
        }

        const invoices = await ordersCollection
          .find(orderMatch)
          .sort({ sale_date: -1, invoice_date: -1, created_at: -1 })
          .limit(1000)
          .toArray();

        const mapped = invoices.map((o) => {
          const total = Number(o.total_amount || o.final_amount || o.grand_total || 0);
          let paid = Number(
            o.payment?.paid_amount ??
            o.payment?.paidAmount ??
            o.paid_amount ??
            o.paidAmount ??
            o.received_amount ??
            0
          );
          const isPaid = Boolean(
            o.status === "paid" ||
            o.status === "Paid" ||
            o.is_paid ||
            (total > 0 && paid >= total)
          );

          let balance = isPaid ? 0 : Math.max(0, total - paid);
          if (isPaid && paid === 0) {
            paid = total;
          }

          const isPartial = !isPaid && paid > 0 && balance > 0;
          const status = isPaid ? "paid" : isPartial ? "partial" : "unpaid";
          const pmId = o.payment_method_id?.toString() || o.payment?.method?.toString() || o.payment_method?.toString();

          const invNum =
            o.invoice_no ||
            o.invoiceNo ||
            o.invoice_number ||
            o.order_id ||
            o.order_number ||
            o.orderNumber ||
            (o._id ? `INV-${o._id.toString().slice(-6).toUpperCase()}` : "-");

          const invDate = o.sale_date || o.invoice_date || o.order_date || o.date || o.created_at;

          return {
            id: o._id.toString(),
            invoice_number: invNum,
            invoice_no: invNum,
            date: invDate,
            total_amount: total,
            paid_amount: paid,
            balance_due: balance,
            status,
            payment_method_name: formatPaymentMethodNames(o, paymentMethodMap, "Cash"),
            items_count: Array.isArray(o.items) ? o.items.length : 0,
            total_quantity: Array.isArray(o.items)
              ? o.items.reduce((s: number, i: any) => s + (Number(i.quantity) || 0), 0)
              : 0,
          };
        });

        return NextResponse.json({ data: mapped });
      } else {
        // Purchases Drilldown
        const billMatch: any = {
          user_id: userObjId,
          is_delete: { $nin: [1, true, "1"] },
          is_deleted: { $nin: [1, true, "1"] },
          isDelete: { $nin: [1, true, "1"] },
          isDeleted: { $ne: true },
          status: { $nin: ["cancelled", "deleted", "inactive", "Cancelled", "Deleted", "Inactive"] },
        };

        if (isWalkIn) {
          billMatch.$or = [
            { party_id: null },
            { party_id: "" },
            { party_id: { $exists: false } },
            { supplier_id: null },
            { supplier_id: "" },
            { supplier_id: { $exists: false } },
          ];
        } else {
          billMatch.$or = [
            { party_id: detailsPartyId },
            ...(partyObjId ? [{ party_id: partyObjId }] : []),
            { "party._id": detailsPartyId },
            ...(partyObjId ? [{ "party._id": partyObjId }] : []),
            { supplier_id: detailsPartyId },
            ...(partyObjId ? [{ supplier_id: partyObjId }] : []),
            { "supplier._id": detailsPartyId },
            ...(partyObjId ? [{ "supplier._id": partyObjId }] : []),
          ];
        }

        const from = parseDateBoundary(fromDate, false);
        const to = parseDateBoundary(toDate, true);
        const dateExpr = buildDateExpr(from, to, [
          "bill_date",
          "billDate",
          "purchase_date",
          "purchaseDate",
          "date",
          "created_at",
        ]);
        if (dateExpr) {
          billMatch.$and = billMatch.$and || [];
          billMatch.$and.push(dateExpr);
        }

        const bills = await purchaseBillsCollection
          .find(billMatch)
          .sort({ bill_date: -1, purchase_date: -1, created_at: -1 })
          .limit(1000)
          .toArray();

        const mapped = bills.map((b) => {
          const total = Number(b.total_amount || b.grand_total || b.final_amount);
          let paid = Number(b.paid_amount || b.paidAmount || b.payment?.paid_amount);
          const isPaid = Boolean(
            b.is_paid ||
            b.status === "paid" ||
            b.status === "Paid" ||
            (total > 0 && paid >= total) ||
            b.balance_due === 0
          );

          let balance = isPaid
            ? 0
            : Number(b.balance_due ?? Math.max(0, total - paid));

          if (isPaid && paid === 0) {
            paid = total;
          }

          const isPartial = !isPaid && paid > 0 && balance > 0;
          const status = isPaid ? "paid" : isPartial ? "partial" : "unpaid";
          const pmId = b.payment_method_id?.toString() || b.payment_method?.toString();

          const billNum =
            b.purchase_number ||
            b.purchaseNumber ||
            b.bill_number ||
            b.bill_no ||
            b.billNo ||
            (b._id ? `BILL-${b._id.toString().slice(-6).toUpperCase()}` : "-");

          return {
            id: b._id.toString(),
            bill_number: billNum,
            date: b.bill_date || b.purchase_date || b.date || b.created_at,
            total_amount: total,
            paid_amount: paid,
            balance_due: balance,
            status,
            payment_method_name: formatPaymentMethodNames(b, paymentMethodMap, "Cash"),
            items_count: Array.isArray(b.items) ? b.items.length : 0,
            total_quantity: Array.isArray(b.items)
              ? b.items.reduce((s: number, i: any) => s + (Number(i.quantity) || 0), 0)
              : 0,
          };
        });

        return NextResponse.json({ data: mapped });
      }
    }

    // --- MODE: SALE BY PARTY ---
    if (mode === "sales") {
      const matchQuery: any = {
        user_id: userObjId,
        is_delete: { $nin: [1, true, "1"] },
        is_deleted: { $nin: [1, true, "1"] },
        isDelete: { $nin: [1, true, "1"] },
        isDeleted: { $ne: true },
        status: { $nin: ["cancelled", "deleted", "inactive", "Cancelled", "Deleted", "Inactive"] },
      };

      if (partyId && partyId !== "all") {
        const partyObjId = isValidObjectId(partyId) ? toObjectId(partyId) : null;
        matchQuery.$or = [
          { customer_id: partyId },
          ...(partyObjId ? [{ customer_id: partyObjId }] : []),
          { "customer._id": partyId },
          ...(partyObjId ? [{ "customer._id": partyObjId }] : []),
        ];
      }

      const from = parseDateBoundary(fromDate, false);
      const to = parseDateBoundary(toDate, true);
      const dateExpr = buildDateExpr(from, to, [
        "sale_date",
        "saleDate",
        "invoice_date",
        "invoiceDate",
        "order_date",
        "date",
        "created_at",
      ]);
      if (dateExpr) {
        matchQuery.$and = matchQuery.$and || [];
        matchQuery.$and.push(dateExpr);
      }

      // Group sales by Customer
      const groupedSales = await ordersCollection
        .aggregate([
          { $match: matchQuery },
          {
            $addFields: {
              computed_total: {
                $toDouble: {
                  $ifNull: [
                    "$total_amount",
                    { $ifNull: ["$final_amount", { $ifNull: ["$grand_total", 0] }] }
                  ]
                }
              },
              raw_paid: {
                $toDouble: {
                  $ifNull: [
                    "$payment.paid_amount",
                    {
                      $ifNull: [
                        "$payment.paidAmount",
                        {
                          $ifNull: [
                            "$paid_amount",
                            {
                              $ifNull: [
                                "$paidAmount",
                                { $ifNull: ["$received_amount", 0] }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
              },
              is_paid_status: {
                $cond: [
                  {
                    $or: [
                      { $eq: ["$status", "paid"] },
                      { $eq: ["$status", "Paid"] },
                      { $eq: ["$is_paid", true] },
                    ]
                  },
                  true,
                  false
                ]
              }
            }
          },
          {
            $addFields: {
              computed_paid: {
                $cond: [
                  { $eq: ["$is_paid_status", true] },
                  {
                    $cond: [
                      { $gt: ["$raw_paid", 0] },
                      "$raw_paid",
                      "$computed_total"
                    ]
                  },
                  "$raw_paid"
                ]
              }
            }
          },
          {
            $addFields: {
              computed_balance: {
                $cond: [
                  { $eq: ["$is_paid_status", true] },
                  0,
                  {
                    $max: [
                      0,
                      { $subtract: ["$computed_total", "$computed_paid"] }
                    ]
                  }
                ]
              }
            }
          },
          {
            $group: {
              _id: {
                $toString: {
                  $ifNull: [
                    "$customer_id",
                    { $ifNull: ["$party_id", "$customer._id"] }
                  ]
                }
              },
              customer_name: {
                $first: {
                  $ifNull: [
                    "$customer_name",
                    { $ifNull: ["$customer.name", "$party_name"] }
                  ]
                }
              },
              customer_phone: {
                $first: {
                  $ifNull: [
                    "$customer_phone",
                    { $ifNull: ["$customer.phone", "$party_phone"] }
                  ]
                }
              },
              total_sales: { $sum: "$computed_total" },
              total_received: { $sum: "$computed_paid" },
              total_balance: { $sum: "$computed_balance" },
              invoices_count: { $sum: 1 },
              last_date: {
                $max: {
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
            }
          }
        ])
        .toArray();

      // Fetch customer metadata for phone / proper name if missing
      const customerIds = groupedSales.map((s) => s._id).filter(Boolean);
      const customerIdFilters: any[] = [];
      customerIds.forEach((id) => {
        customerIdFilters.push(id);
        if (isValidObjectId(id)) {
          customerIdFilters.push(toObjectId(id));
        }
      });

      const customerMetaList = await customersCollection
        .find({
          _id: { $in: customerIdFilters },
        })
        .project({ _id: 1, name: 1, phone: 1, company_name: 1, balance: 1 })
        .toArray();

      const customerMetaMap = new Map<string, any>();
      customerMetaList.forEach((c) => customerMetaMap.set(c._id.toString(), c));

      let rows = groupedSales.map((item) => {
        const meta = customerMetaMap.get(item._id);
        const name = item.customer_name || meta?.name || meta?.company_name || "Cash Sale";
        const phone = item.customer_phone || meta?.phone || "";
        const totalSales = Number(item.total_sales || 0);
        const received = Number(item.total_received || 0);
        const balance = Number(item.total_balance ?? Math.max(0, totalSales - received));

        return {
          party_id: item._id || "",
          party_name: name,
          party_phone: phone,
          total_amount: totalSales,
          paid_amount: received,
          balance_due: balance,
          transactions_count: Number(item.invoices_count || 0),
          last_date: item.last_date || null,
        };
      });

      // Search filter
      if (search) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (r) => r.party_name.toLowerCase().includes(q) || r.party_phone.toLowerCase().includes(q)
        );
      }

      // Min/Max Amount filter
      if (minAmount && !isNaN(parseFloat(minAmount))) {
        const min = parseFloat(minAmount);
        rows = rows.filter((r) => r.total_amount >= min);
      }
      if (maxAmount && !isNaN(parseFloat(maxAmount))) {
        const max = parseFloat(maxAmount);
        rows = rows.filter((r) => r.total_amount <= max);
      }

      // Sorting
      rows.sort((a, b) => {
        let valA: any = a[sortBy as keyof typeof a];
        let valB: any = b[sortBy as keyof typeof b];

        if (typeof valA === "string") {
          valA = valA.toLowerCase();
          valB = (valB || "").toLowerCase();
          return sortOrder === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }

        valA = Number(valA || 0);
        valB = Number(valB || 0);
        return sortOrder === "asc" ? valA - valB : valB - valA;
      });

      // KPIs
      let totalAmount = 0;
      let totalPaid = 0;
      let totalBalanceDue = 0;
      let totalTransactionsCount = 0;

      rows.forEach((r) => {
        totalAmount += r.total_amount;
        totalPaid += r.paid_amount;
        totalBalanceDue += r.balance_due;
        totalTransactionsCount += r.transactions_count;
      });

      const totalPartiesCount = rows.length;
      const paginatedRows = limit > 0 ? rows.slice(skip, skip + limit) : rows;

      return NextResponse.json({
        data: paginatedRows,
        summary: {
          totalAmount,
          totalPaid,
          totalBalanceDue,
          totalPartiesCount,
          totalTransactionsCount,
        },
        pagination: {
          total: totalPartiesCount,
          page,
          limit,
          totalPages: limit > 0 ? Math.ceil(totalPartiesCount / limit) : 1,
        },
      });
    }

    // --- MODE: PURCHASE BY PARTY ---
    if (mode === "purchases") {
      const matchQuery: any = {
        user_id: userObjId,
        is_delete: { $nin: [1, true, "1"] },
        is_deleted: { $nin: [1, true, "1"] },
        isDelete: { $nin: [1, true, "1"] },
        isDeleted: { $ne: true },
        status: { $nin: ["cancelled", "deleted", "inactive", "Cancelled", "Deleted", "Inactive"] },
      };

      if (partyId && partyId !== "all") {
        const partyObjId = isValidObjectId(partyId) ? toObjectId(partyId) : null;
        matchQuery.$or = [
          { party_id: partyId },
          ...(partyObjId ? [{ party_id: partyObjId }] : []),
          { "party._id": partyId },
          ...(partyObjId ? [{ "party._id": partyObjId }] : []),
        ];
      }

      const from = parseDateBoundary(fromDate, false);
      const to = parseDateBoundary(toDate, true);
      const dateExpr = buildDateExpr(from, to, [
        "bill_date",
        "billDate",
        "purchase_date",
        "purchaseDate",
        "date",
        "created_at",
      ]);
      if (dateExpr) {
        matchQuery.$and = matchQuery.$and || [];
        matchQuery.$and.push(dateExpr);
      }

      // Group purchases by Supplier/Party
      const groupedPurchases = await purchaseBillsCollection
        .aggregate([
          { $match: matchQuery },
          {
            $addFields: {
              computed_total: {
                $toDouble: {
                  $ifNull: [
                    "$total_amount",
                    { $ifNull: ["$grand_total", { $ifNull: ["$final_amount", 0] }] }
                  ]
                }
              },
              is_bill_paid: {
                $cond: [
                  {
                    $or: [
                      { $eq: ["$is_paid", true] },
                      { $eq: ["$is_paid", 1] },
                      { $eq: ["$is_paid", "true"] },
                      { $eq: ["$status", "paid"] },
                      { $eq: ["$status", "Paid"] },
                    ]
                  },
                  true,
                  false
                ]
              },
              raw_paid: {
                $toDouble: {
                  $ifNull: [
                    "$paid_amount",
                    {
                      $ifNull: [
                        "$paidAmount",
                        { $ifNull: ["$payment.paid_amount", 0] }
                      ]
                    }
                  ]
                }
              },
              raw_balance: {
                $toDouble: {
                  $ifNull: [
                    "$balance_due",
                    { $ifNull: ["$balanceDue", null] }
                  ]
                }
              }
            }
          },
          {
            $addFields: {
              computed_paid: {
                $cond: [
                  { $eq: ["$is_bill_paid", true] },
                  {
                    $cond: [
                      { $gt: ["$raw_paid", 0] },
                      "$raw_paid",
                      "$computed_total"
                    ]
                  },
                  "$raw_paid"
                ]
              },
              computed_balance: {
                $cond: [
                  { $eq: ["$is_bill_paid", true] },
                  0,
                  {
                    $cond: [
                      { $ne: ["$raw_balance", null] },
                      "$raw_balance",
                      {
                        $max: [
                          0,
                          { $subtract: ["$computed_total", "$computed_paid"] }
                        ]
                      }
                    ]
                  }
                ]
              }
            }
          },
          {
            $group: {
              _id: {
                $toString: {
                  $ifNull: [
                    "$party_id",
                    { $ifNull: ["$party._id", "$supplier_id"] }
                  ]
                }
              },
              party_name: {
                $first: {
                  $ifNull: [
                    "$party_name",
                    { $ifNull: ["$party.name", "$supplier_name"] }
                  ]
                }
              },
              total_purchases: { $sum: "$computed_total" },
              total_paid: { $sum: "$computed_paid" },
              total_balance: { $sum: "$computed_balance" },
              bills_count: { $sum: 1 },
              last_date: {
                $max: {
                  $ifNull: [
                    "$bill_date",
                    {
                      $ifNull: [
                        "$billDate",
                        {
                          $ifNull: [
                            "$purchase_date",
                            {
                              $ifNull: [
                                "$purchaseDate",
                                { $ifNull: ["$date", "$created_at"] },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            }
          }
        ])
        .toArray();

      // Fetch party phone from customers collection
      const partyIds = groupedPurchases.map((p) => p._id).filter(Boolean);
      const partyIdFilters: any[] = [];
      partyIds.forEach((id) => {
        partyIdFilters.push(id);
        if (isValidObjectId(id)) {
          partyIdFilters.push(toObjectId(id));
        }
      });

      const partyMetaList = await customersCollection
        .find({
          _id: { $in: partyIdFilters },
        })
        .project({ _id: 1, name: 1, phone: 1, company_name: 1, balance: 1 })
        .toArray();

      const partyMetaMap = new Map<string, any>();
      partyMetaList.forEach((c) => partyMetaMap.set(c._id.toString(), c));

      let rows = groupedPurchases.map((item) => {
        const meta = partyMetaMap.get(item._id);
        const name = item.party_name || meta?.name || meta?.company_name || "Supplier";
        const phone = item.party_phone || meta?.phone || "";
        const totalPurchases = Number(item.total_purchases || 0);
        const paid = Number(item.total_paid || 0);
        const balance = Number(item.total_balance ?? Math.max(0, totalPurchases - paid));

        return {
          party_id: item._id || "unknown",
          party_name: name,
          party_phone: phone,
          total_amount: totalPurchases,
          paid_amount: paid,
          balance_due: balance,
          transactions_count: Number(item.bills_count || 0),
          last_date: item.last_date || null,
        };
      });

      // Search filter
      if (search) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (r) => r.party_name.toLowerCase().includes(q) || r.party_phone.toLowerCase().includes(q)
        );
      }

      // Min/Max Amount filter
      if (minAmount && !isNaN(parseFloat(minAmount))) {
        const min = parseFloat(minAmount);
        rows = rows.filter((r) => r.total_amount >= min);
      }
      if (maxAmount && !isNaN(parseFloat(maxAmount))) {
        const max = parseFloat(maxAmount);
        rows = rows.filter((r) => r.total_amount <= max);
      }

      // Sorting
      rows.sort((a, b) => {
        let valA: any = a[sortBy as keyof typeof a];
        let valB: any = b[sortBy as keyof typeof b];

        if (typeof valA === "string") {
          valA = valA.toLowerCase();
          valB = (valB || "").toLowerCase();
          return sortOrder === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }

        valA = Number(valA || 0);
        valB = Number(valB || 0);
        return sortOrder === "asc" ? valA - valB : valB - valA;
      });

      // KPIs
      let totalAmount = 0;
      let totalPaid = 0;
      let totalBalanceDue = 0;
      let totalTransactionsCount = 0;

      rows.forEach((r) => {
        totalAmount += r.total_amount;
        totalPaid += r.paid_amount;
        totalBalanceDue += r.balance_due;
        totalTransactionsCount += r.transactions_count;
      });

      const totalPartiesCount = rows.length;
      const paginatedRows = limit > 0 ? rows.slice(skip, skip + limit) : rows;

      return NextResponse.json({
        data: paginatedRows,
        summary: {
          totalAmount,
          totalPaid,
          totalBalanceDue,
          totalPartiesCount,
          totalTransactionsCount,
        },
        pagination: {
          total: totalPartiesCount,
          page,
          limit,
          totalPages: limit > 0 ? Math.ceil(totalPartiesCount / limit) : 1,
        },
      });
    }

    return NextResponse.json({ error: "Invalid mode. Use 'sales' or 'purchases'." }, { status: 400 });
  } catch (error: any) {
    console.error("Error in party-wise report API:", error);
    return NextResponse.json(
      { error: "Failed to generate report", details: error.message },
      { status: 500 }
    );
  }
}
