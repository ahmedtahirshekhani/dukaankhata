
// src/app/[locale]/api/purchase-bills/route.ts
import {
  getCollection,
  COLLECTIONS,
  toObjectId,
  isValidObjectId,
  setLastUpdated,
  updateUserLastActivity,
} from "@/lib/db/mongodb";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { appendPartyLedgerEntry, reconcilePartyBalanceServer } from "@/lib/ledger/customer-ledger";
import { generateReferenceNumber } from "@/lib/utils";
import { parseSafeDate } from "@/lib/date-utils";
import { requirePermission } from "@/lib/auth/rbac";
import { ObjectId } from "mongodb";
import {
  assertOutgoingSplitBalances,
  insertSplitCashTransactions,
  resolveStoredDocumentPayment,
  toStoredMethodId,
} from "@/lib/payment-methods/resolve-document-payment";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Helper to check if product is goods (not service)
function isGoodsProduct(productDoc: any): boolean {
  const type = productDoc?.type;
  return !type || type === "goods" || type === "good";
}

// Increment stock for purchase bill items
async function applyPurchaseBillStock(
  productsCollection: any,
  items: any[],
  userId: string
): Promise<void> {
  if (!items || !Array.isArray(items)) return;

  const { adjustStock } = await import('@/lib/db/stock-manager');
  for (const item of items) {
    if (!item.product_id || !isValidObjectId(item.product_id.toString())) {
      continue;
    }
    const productDoc = await productsCollection.findOne({ _id: toObjectId(item.product_id.toString()) });
    if (!productDoc) continue;
    if (!isGoodsProduct(productDoc)) continue;

    const qty = Number(item.quantity) || 0;
    if (qty <= 0) continue;

    await adjustStock(item.product_id.toString(), userId, qty);
  }
}

// Revert/Deduct stock for purchase bill items (reversing purchase)
async function reversePurchaseBillStock(
  productsCollection: any,
  items: any[],
  userId: string
): Promise<void> {
  if (!items || !Array.isArray(items)) return;

  const { adjustStock } = await import('@/lib/db/stock-manager');
  for (const item of items) {
    if (!item.product_id || !isValidObjectId(item.product_id.toString())) {
      continue;
    }
    const productDoc = await productsCollection.findOne({ _id: toObjectId(item.product_id.toString()) });
    if (!productDoc) continue;
    if (!isGoodsProduct(productDoc)) continue;

    const qty = Number(item.quantity) || 0;
    if (qty <= 0) continue;

    await adjustStock(item.product_id.toString(), userId, -qty);
  }
}


export async function GET(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authCheck = await requirePermission("purchase.view_purchase_bill");
  if (!authCheck.allowed) return authCheck.response!;

  const url = new URL(request.url);
  const billId = url.searchParams.get("id");
  const page = parseInt(url.searchParams.get("page") || "1");
  const limit = parseInt(url.searchParams.get("limit") || "10");
  const search = url.searchParams.get("search") || "";
  const skip = (page - 1) * limit;

  const purchaseBillsCollection = await getCollection(COLLECTIONS.PURCHASE_BILLS);

  try {
    if (billId) {
      if (!isValidObjectId(billId)) {
        return NextResponse.json({ error: "Invalid bill ID" }, { status: 400 });
      }
      const bill = await purchaseBillsCollection.findOne({
        _id: toObjectId(billId),
        user_id: toObjectId(user.id),
      });

      if (!bill) {
        return NextResponse.json({ error: "Bill not found" }, { status: 404 });
      }

      return NextResponse.json({
        ...bill,
        id: bill._id.toString(),
        party_id: bill.party_id.toString(),
      });
    }

    // Match query
    const matchQuery: any = { user_id: toObjectId(user.id) };

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");
      matchQuery.$or = [
        { purchase_number: searchRegex },
        { purchase_no: searchRegex },
        { bill_number: searchRegex },
        { party_name: searchRegex },
        { description: searchRegex },
        { "items.product_name": searchRegex },
      ];
    }

    const pipeline: any[] = [
      { $match: matchQuery },
      {
        $addFields: {
          effective_date: {
            $ifNull: [
              "$bill_date",
              { $ifNull: ["$purchase_date", { $ifNull: ["$date", "$created_at"] }] }
            ]
          }
        }
      },
      { $sort: { effective_date: -1, created_at: -1 } },
      {
        $facet: {
          metadata: [{ $count: "total" }],
          data: [{ $skip: skip }, { $limit: limit }],
        },
      },
    ];

    const result = await purchaseBillsCollection.aggregate(pipeline).toArray();
    const bills = result[0].data || [];
    const total = result[0].metadata[0]?.total || 0;

    const formattedBills = bills.map((bill: any) => ({
      id: bill._id.toString(),
      purchase_number: bill.purchase_number || bill.purchase_no || bill.bill_number || null,
      purchase_no: bill.purchase_no || bill.purchase_number || bill.bill_number || null,
      bill_number: bill.bill_number || bill.purchase_number || null,
      party_id: bill.party_id.toString(),
      party_name: bill.party_name,
      items: bill.items || [],
      discount: bill.discount || 0,
      discount_type: bill.discount_type || "fixed",
      tax: bill.tax || 0,
      tax_type: bill.tax_type || "fixed",
      total_amount: bill.total_amount,
      paid_amount: bill.paid_amount || 0,
      balance_due: bill.balance_due || 0,
      is_paid: bill.is_paid || false,
      payment_method_id: bill.payment_method_id || null,
      payment_method_name: bill.payment_method_name || null,
      splits: Array.isArray(bill.splits) ? bill.splits : undefined,
      description: bill.description || null,
      bill_date: bill.bill_date || bill.date || bill.purchase_date || bill.created_at,
      purchase_date: bill.purchase_date || bill.bill_date || bill.created_at,
      date: bill.date || bill.bill_date || bill.created_at,
      created_at: bill.created_at,
      updated_at: bill.updated_at || null,
    }));

    await updateUserLastActivity();
    return NextResponse.json({
      bills: formattedBills,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error: unknown) {
    console.error("Error fetching purchase bills:", error);
    return NextResponse.json(
      { error: "Failed to fetch purchase bills" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authCheck = await requirePermission("purchase.create_purchase_bill");
  if (!authCheck.allowed) return authCheck.response!;

  const body = await request.json();
  return handleCreatePurchaseBill(user, body);
}

async function handleCreatePurchaseBill(user: { id: string }, body: any) {
  const {
    party_id: partyId,
    party_name: partyName,
    purchase_number,
    purchase_no,
    bill_number,
    items,
    discount,
    discount_type: discountType,
    tax,
    tax_type: taxType,
    total_amount: totalAmount,
    paid_amount: paidAmount,
    balance_due: balanceDue,
    is_paid: isPaid = false,
    payment_method_id: paymentMethodId,
    payment_method_name: paymentMethodName,
    description,
    bill_date: customBillDate,
    date: customDate,
    created_at: customCreatedAt,
  } = body;

  try {
    if (!partyId || !partyName) {
      return NextResponse.json(
        { error: "Party ID and name are required" },
        { status: 400 }
      );
    }

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: "At least one item is required" },
        { status: 400 }
      );
    }

    if (typeof totalAmount !== "number" || totalAmount <= 0) {
      return NextResponse.json(
        { error: "Total amount must be greater than 0" },
        { status: 400 }
      );
    }

    const purchaseBillsCollection = await getCollection(
      COLLECTIONS.PURCHASE_BILLS
    );
    const partiesCollection = await getCollection(COLLECTIONS.PARTIES);
    const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);

    const userObjId = toObjectId(user.id);
    const partyObjId = toObjectId(partyId);

    const party = await partiesCollection.findOne(
      { _id: partyObjId, user_id: userObjId },
      { projection: { _id: 1 } }
    );

    if (!party) {
      return NextResponse.json(
        { error: "Party not found" },
        { status: 404 }
      );
    }

    const enrichedItems = await Promise.all(
      items.map(async (item: any) => {
        let productName = item.product_name;
        let productDescription = item.product_description || "";

        if (item.product_id && isValidObjectId(item.product_id)) {
          const productObjId = toObjectId(item.product_id);
          const product = await productsCollection.findOne(
            { _id: productObjId },
            { projection: { name: 1, description: 1 } }
          );
          if (product) {
            productName = productName || product.name;
            productDescription = productDescription || product.description;
          }
        }

        const productId = item.product_id && isValidObjectId(item.product_id) ? toObjectId(item.product_id) : null;

        return {
          product_id: productId,
          product_name: productName,
          product_description: productDescription,
          quantity: Number(item.quantity) || 0,
          cost_price: Number(item.cost_price) || 0,
          amount: Number(item.amount) || 0,
        };
      })
    );

    const resolvedPayment = await resolveStoredDocumentPayment({
      userId: user.id,
      body,
      requireAmount: false,
    });
    if (!resolvedPayment.ok && (Number(paidAmount) || 0) > 0) {
      return NextResponse.json({ error: resolvedPayment.error }, { status: 400 });
    }
    const storedPayment = resolvedPayment.ok
      ? resolvedPayment.payment
      : { method: paymentMethodId || "", amount: Number(paidAmount) || 0, splits: undefined };
    const resolvedSplits = resolvedPayment.ok ? resolvedPayment.splits : [];

    // Validate payment amount & method balance for new purchase bill
    const finalPaidAmount = storedPayment.amount || Number(paidAmount) || 0;
    if (finalPaidAmount > totalAmount) {
      return NextResponse.json(
        { error: "Paid amount cannot exceed total amount" },
        { status: 400 }
      );
    }

    if (finalPaidAmount > 0) {
      const balanceCheck = await assertOutgoingSplitBalances({
        userId: user.id,
        splits: resolvedSplits.length > 0
          ? resolvedSplits
          : [{ method: (storedPayment.method || paymentMethodId || "cash").toString(), amount: finalPaidAmount }],
      });
      if (!balanceCheck.ok) {
        return NextResponse.json(
          {
            error: "insufficient_balance",
            message: balanceCheck.message,
            availableBalance: balanceCheck.availableBalance,
            requiredAmount: balanceCheck.requiredAmount,
          },
          { status: 400 }
        );
      }
    }

    const finalBalanceDue = totalAmount - finalPaidAmount;
    const finalIsPaid = finalBalanceDue === 0;

    const finalPurchaseNo = purchase_number || purchase_no || bill_number || generateReferenceNumber("PUR");
    const now = new Date();

    const rawDateInput = customBillDate || customDate;
    const finalBillDate = rawDateInput ? parseSafeDate(rawDateInput) : (customCreatedAt ? new Date(customCreatedAt) : now);
    const finalCreatedAt = customCreatedAt ? new Date(customCreatedAt) : now;

    const existingBill = await purchaseBillsCollection.findOne({
      user_id: userObjId,
      $or: [
        { bill_number: finalPurchaseNo },
        { purchase_number: finalPurchaseNo },
        { purchase_no: finalPurchaseNo },
      ],
    });
    if (existingBill) {
      return NextResponse.json(
        {
          success: true,
          id: existingBill._id.toString(),
          _id: existingBill._id.toString(),
          message: "Purchase bill already exists",
        },
        { status: 200 }
      );
    }

    const billResult = await purchaseBillsCollection.insertOne({
      user_id: userObjId,
      purchase_number: finalPurchaseNo,
      purchase_no: finalPurchaseNo,
      bill_number: finalPurchaseNo,
      party_id: partyObjId,
      party_name: partyName,
      items: enrichedItems,
      discount: Number(discount) || 0,
      discount_type: discountType || "fixed",
      tax: Number(tax) || 0,
      tax_type: taxType || "fixed",
      total_amount: totalAmount,
      paid_amount: finalPaidAmount,
      balance_due: finalBalanceDue,
      is_paid: finalIsPaid,
      payment_method_id: storedPayment.method ? toStoredMethodId(storedPayment.method) : (paymentMethodId || null),
      payment_method_name: paymentMethodName || null,
      splits: storedPayment.splits || [],
      description: description || null,
      bill_date: finalBillDate,
      purchase_date: finalBillDate,
      date: finalBillDate,
      created_at: finalCreatedAt,
      updated_at: now,
    });

    // Apply stock increment and update valuation (Average cost or FIFO batches)
    const { applyPurchaseInwardServer } = await import("@/lib/inventory/valuation-engine");
    await applyPurchaseInwardServer({
      userId: user.id,
      billId: billResult.insertedId.toString(),
      billNumber: finalPurchaseNo,
      items: enrichedItems,
      billDate: finalBillDate,
    });

    // Record ledger entry
    if (totalAmount !== 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: partyId,
          eventKey: `purchase_bill_${billResult.insertedId.toString()}`,
          eventType: "purchase_bill_debit",
          eventSource: "party_transaction",
          eventSourceId: billResult.insertedId.toString(),
          amountDelta: -totalAmount,
          effectiveAt: finalBillDate,
          metadata: {
            bill_id: billResult.insertedId.toString(),
            purchase_number: finalPurchaseNo,
            party_name: partyName,
            total_amount: totalAmount,
          },
        });
      } catch (ledgerError) {
        console.error("Error recording ledger entry:", ledgerError);
      }
    }

    if (finalPaidAmount > 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: partyId,
          eventKey: `purchase_bill_payment_${billResult.insertedId.toString()}`,
          eventType: "purchase_bill_credit",
          eventSource: "party_transaction",
          eventSourceId: billResult.insertedId.toString(),
          amountDelta: finalPaidAmount,
          effectiveAt: finalBillDate,
          metadata: {
            bill_id: billResult.insertedId.toString(),
            purchase_number: finalPurchaseNo,
            party_name: partyName,
            paid_amount: finalPaidAmount,
            note: "Payment recorded with bill",
          },
        });

        await insertSplitCashTransactions({
          userId: user.id,
          orderId: billResult.insertedId,
          splits: resolvedSplits,
          amountFallback: finalPaidAmount,
          methodFallback: (storedPayment.method || paymentMethodId || "cash").toString(),
          category: "purchasing",
          type: "expense",
          description: `Payment for purchase bill #${billResult.insertedId.toString()}`,
          paymentDate: finalBillDate,
        });
      } catch (err) {
        console.error("Error recording payment:", err);
      }
    }

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json(
      {
        success: true,
        id: billResult.insertedId.toString(),
        _id: billResult.insertedId.toString(),
        message: "Purchase bill created successfully",
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error("Error creating purchase bill:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Failed to create purchase bill";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authCheck = await requirePermission("purchase.edit_purchase_bill");
  if (!authCheck.allowed) return authCheck.response!;

  const body = await request.json();
  const {
    id,
    party_id: partyId,
    party_name: partyName,
    purchase_number,
    purchase_no,
    bill_number,
    items,
    discount,
    discount_type: discountType,
    tax,
    tax_type: taxType,
    total_amount: totalAmount,
    paid_amount: paidAmount,
    balance_due: balanceDue,
    is_paid: isPaid,
    payment_method_id: paymentMethodId,
    payment_method_name: paymentMethodName,
    description,
    bill_date: customBillDate,
    date: customDate,
    purchase_date: customPurchaseDate,
  } = body;

  try {
    if (!id) {
      return NextResponse.json(
        { error: "Bill ID is required" },
        { status: 400 }
      );
    }

    // If ID is not a valid ObjectId (e.g. "local_pb_..."), this bill was created offline
    // and hasn't been created on the server yet. Delegate to handleCreatePurchaseBill!
    if (!isValidObjectId(id)) {
      return handleCreatePurchaseBill(user, body);
    }

    const purchaseBillsCollection = await getCollection(
      COLLECTIONS.PURCHASE_BILLS
    );
    const userObjId = toObjectId(user.id);
    const billObjId = toObjectId(id);
    const filter = { _id: billObjId, user_id: userObjId };

    // Fetch existing bill to revert old stock
    const oldBill = await purchaseBillsCollection.findOne(filter);
    if (!oldBill) {
      return handleCreatePurchaseBill(user, body);
    }

    const resolvedPayment = await resolveStoredDocumentPayment({
      userId: user.id,
      body,
      requireAmount: false,
    });
    if (!resolvedPayment.ok && (Number(paidAmount) || 0) > 0) {
      return NextResponse.json({ error: resolvedPayment.error }, { status: 400 });
    }
    const storedPayment = resolvedPayment.ok
      ? resolvedPayment.payment
      : { method: paymentMethodId || oldBill.payment_method_id || "", amount: Number(paidAmount) || 0, splits: undefined };
    const resolvedSplits = resolvedPayment.ok ? resolvedPayment.splits : [];

    const finalPaidAmount = storedPayment.amount || Number(paidAmount) || 0;
    if (finalPaidAmount > totalAmount) {
      return NextResponse.json(
        { error: "Paid amount cannot exceed total amount" },
        { status: 400 }
      );
    }

    if (finalPaidAmount > 0) {
      const balanceCheck = await assertOutgoingSplitBalances({
        userId: user.id,
        splits: resolvedSplits.length > 0
          ? resolvedSplits
          : [{ method: (storedPayment.method || paymentMethodId || oldBill.payment_method_id || "cash").toString(), amount: finalPaidAmount }],
        excludeSource: oldBill,
      });
      if (!balanceCheck.ok) {
        return NextResponse.json(
          {
            error: "insufficient_balance",
            message: balanceCheck.message,
            availableBalance: balanceCheck.availableBalance,
            requiredAmount: balanceCheck.requiredAmount,
          },
          { status: 400 }
        );
      }
    }

    const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);

    // Collect product IDs in the incoming updated bill so we only resequence them once (in applyPurchaseInwardServer),
    // while any product removed from the bill still gets resequenced inside reversePurchaseInwardServer.
    const incomingProductIds = new Set<string>(
      (Array.isArray(items) ? items : oldBill.items || [])
        .map((it: any) => it?.product_id?.toString())
        .filter((pid: any): pid is string => Boolean(pid))
    );

    // Revert stock and batches of old items
    const { reversePurchaseInwardServer, applyPurchaseInwardServer } = await import("@/lib/inventory/valuation-engine");
    if (oldBill.items && oldBill.items.length > 0) {
      await reversePurchaseInwardServer({
        userId: user.id,
        billId: billObjId.toString(),
        items: oldBill.items,
        skipResequenceProductIds: incomingProductIds,
      });
    }

    // Process new items if provided in request
    let enrichedItems = oldBill.items;
    if (Array.isArray(items)) {
      enrichedItems = await Promise.all(
        items.map(async (item: any) => {
          let productName = item.product_name;
          let productDescription = item.product_description || "";

          if (item.product_id && isValidObjectId(item.product_id)) {
            const productObjId = toObjectId(item.product_id);
            const product = await productsCollection.findOne(
              { _id: productObjId },
              { projection: { name: 1, description: 1 } }
            );
            if (product) {
              productName = productName || product.name;
              productDescription = productDescription || product.description;
            }
          }

          const productId = item.product_id && isValidObjectId(item.product_id) ? toObjectId(item.product_id) : null;

          return {
            product_id: productId,
            product_name: productName,
            product_description: productDescription,
            quantity: Number(item.quantity) || 0,
            cost_price: Number(item.cost_price) || 0,
            amount: Number(item.amount) || 0,
          };
        })
      );
    }

    const rawBillDate = customBillDate || customDate || customPurchaseDate;
    const finalBillDate = rawBillDate ? parseSafeDate(rawBillDate) : (oldBill.bill_date || new Date());

    // Apply new stock and valuation
    await applyPurchaseInwardServer({
      userId: user.id,
      billId: billObjId.toString(),
      billNumber: purchase_number || purchase_no || bill_number || oldBill.purchase_number || "PUR",
      items: enrichedItems,
      billDate: finalBillDate,
    });

    const finalBalanceDue = totalAmount - finalPaidAmount;
    const finalIsPaid = finalBalanceDue === 0;

    // Prepare update fields (without updated_at, helper will add it)
    const updateData: any = {
      discount: Number(discount),
      discount_type: discountType || "fixed",
      tax: Number(tax),
      tax_type: taxType || "fixed",
      total_amount: totalAmount,
      paid_amount: finalPaidAmount,
      balance_due: finalBalanceDue,
      is_paid: finalIsPaid,
      payment_method_id: storedPayment.method ? toStoredMethodId(storedPayment.method) : (paymentMethodId || null),
      payment_method_name: paymentMethodName || null,
      splits: storedPayment.splits || [],
      description: description || null,
    };

    if (rawBillDate) {
      const bDate = parseSafeDate(rawBillDate);
      updateData.bill_date = bDate;
      updateData.purchase_date = bDate;
      updateData.date = bDate;
    }

    if (purchase_number || purchase_no || bill_number) {
      const pNo = purchase_number || purchase_no || bill_number;
      updateData.purchase_number = pNo;
      updateData.purchase_no = pNo;
      updateData.bill_number = pNo;
    }

    if (partyId && isValidObjectId(partyId)) {
      updateData.party_id = toObjectId(partyId);
    }
    if (partyName) {
      updateData.party_name = partyName;
    }
    if (Array.isArray(items)) {
      updateData.items = enrichedItems;
    }

    // Revert old ledger entry before updating
    if (oldBill.total_amount && oldBill.total_amount !== 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: oldBill.party_id.toString(),
          eventKey: `purchase_bill_revert_${billObjId.toString()}_${Date.now()}`,
          eventType: "manual_adjustment",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: oldBill.total_amount, // Revert negative by adding positive
          effectiveAt: new Date(),
          metadata: {
            bill_id: billObjId.toString(),
            party_name: oldBill.party_name,
            note: "Reverted due to edit",
          },
        });
      } catch (ledgerError) {
        console.error("Error reverting ledger entry:", ledgerError);
      }
    }
    if (oldBill.paid_amount && oldBill.paid_amount > 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: oldBill.party_id.toString(),
          eventKey: `purchase_bill_payment_revert_${billObjId.toString()}_${Date.now()}`,
          eventType: "manual_adjustment",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: -oldBill.paid_amount, // Revert positive by adding negative
          effectiveAt: new Date(),
          metadata: {
            bill_id: billObjId.toString(),
            party_name: oldBill.party_name,
            note: "Reverted payment due to edit",
          },
        });
      } catch (err) {
        console.error("Error reverting payment ledger entry:", err);
      }
    }

    // Delete old transactions
    const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
    await transactionsCollection.deleteMany({
      user_id: userObjId,
      order_id: billObjId,
    });

    // ✅ Use setLastUpdated helper
    const updateResult = await setLastUpdated(
      purchaseBillsCollection,
      filter,
      updateData
    );

    if (updateResult.matchedCount === 0) {
      return NextResponse.json(
        { error: "Purchase bill not found" },
        { status: 404 }
      );
    }

    // Record new ledger entry
    if (totalAmount !== 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: partyId,
          eventKey: `purchase_bill_${billObjId.toString()}_${Date.now()}`,
          eventType: "purchase_bill_debit",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: -totalAmount,
          effectiveAt: finalBillDate,
          metadata: {
            bill_id: billObjId.toString(),
            purchase_number: updateData.purchase_number || oldBill.purchase_number || oldBill.purchase_no || oldBill.bill_number,
            party_name: partyName,
            total_amount: totalAmount,
            note: "Updated bill amount",
          },
        });
      } catch (ledgerError) {
        console.error("Error recording new ledger entry:", ledgerError);
      }
    }

    if (finalPaidAmount > 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: partyId,
          eventKey: `purchase_bill_payment_${billObjId.toString()}_${Date.now()}`,
          eventType: "purchase_bill_credit",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: finalPaidAmount,
          effectiveAt: finalBillDate,
          metadata: {
            bill_id: billObjId.toString(),
            purchase_number: updateData.purchase_number || oldBill.purchase_number || oldBill.purchase_no || oldBill.bill_number,
            party_name: partyName,
            paid_amount: finalPaidAmount,
            note: "Updated payment amount",
          },
        });

        await insertSplitCashTransactions({
          userId: user.id,
          orderId: billObjId,
          splits: resolvedSplits,
          amountFallback: finalPaidAmount,
          methodFallback: (storedPayment.method || paymentMethodId || "cash").toString(),
          category: "purchasing",
          type: "expense",
          description: `Payment for purchase bill #${billObjId.toString()}`,
          paymentDate: finalBillDate,
        });
      } catch (err) {
        console.error("Error recording updated payment:", err);
      }
    }

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({
      success: true,
      message: "Purchase bill updated successfully",
    });
  } catch (error: unknown) {
    console.error("Error updating purchase bill:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Failed to update purchase bill";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = (await getCurrentUser()) as { id: string } | null;

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const authCheck = await requirePermission("purchase.delete_purchase_bill");
  if (!authCheck.allowed) return authCheck.response!;

  const url = new URL(request.url);
  const id = url.searchParams.get("id");

  try {
    if (!id || !isValidObjectId(id)) {
      return NextResponse.json({ success: true, message: "Local or invalid purchase bill ignored", deletedCount: 0 });
    }

    const purchaseBillsCollection = await getCollection(
      COLLECTIONS.PURCHASE_BILLS
    );

    const userObjId = toObjectId(user.id);
    const billObjId = toObjectId(id);

    // Fetch existing bill to reverse stock before deletion
    const oldBill = await purchaseBillsCollection.findOne({
      _id: billObjId,
      user_id: userObjId,
    });

    if (!oldBill) {
      return NextResponse.json(
        { error: "Purchase bill not found" },
        { status: 404 }
      );
    }

    const productsCollection = await getCollection(COLLECTIONS.PRODUCTS);

    // Reverse stock and inventory batches of all items
    const { reversePurchaseInwardServer } = await import("@/lib/inventory/valuation-engine");
    if (oldBill.items && oldBill.items.length > 0) {
      await reversePurchaseInwardServer({
        userId: user.id,
        billId: billObjId.toString(),
        items: oldBill.items,
      });
    }

    const result = await purchaseBillsCollection.deleteOne({
      _id: billObjId,
      user_id: userObjId,
    });

    if (result.deletedCount === 0) {
      return NextResponse.json(
        { error: "Purchase bill not found" },
        { status: 404 }
      );
    }

    // Revert ledger entry for deletion
    if (oldBill.total_amount && oldBill.total_amount !== 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: oldBill.party_id.toString(),
          eventKey: `purchase_bill_delete_${billObjId.toString()}_${Date.now()}`,
          eventType: "manual_adjustment",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: oldBill.total_amount,
          effectiveAt: new Date(),
          metadata: {
            bill_id: billObjId.toString(),
            party_name: oldBill.party_name,
            note: "Reverted due to deletion",
          },
        });
      } catch (ledgerError) {
        console.error("Error reverting ledger entry for delete:", ledgerError);
      }
    }

    if (oldBill.paid_amount && oldBill.paid_amount > 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId: oldBill.party_id.toString(),
          eventKey: `purchase_bill_payment_delete_${billObjId.toString()}_${Date.now()}`,
          eventType: "manual_adjustment",
          eventSource: "party_transaction",
          eventSourceId: billObjId.toString(),
          amountDelta: -oldBill.paid_amount,
          effectiveAt: new Date(),
          metadata: {
            bill_id: billObjId.toString(),
            party_name: oldBill.party_name,
            note: "Reverted payment due to deletion",
          },
        });
      } catch (err) {
        console.error("Error reverting payment for delete:", err);
      }
    }

    const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
    await transactionsCollection.deleteMany({
      user_id: userObjId,
      order_id: billObjId,
    });

    if (oldBill.party_id) {
      try {
        await reconcilePartyBalanceServer(user.id, oldBill.party_id.toString());
      } catch (recErr) {
        console.error("Error reconciling party balance on purchase bill delete:", recErr);
      }
    }

    // ✅ Update user's last activity after deletion
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({
      success: true,
      message: "Purchase bill deleted successfully",
    });
  } catch (error: unknown) {
    console.error("Error deleting purchase bill:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Failed to delete purchase bill";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}