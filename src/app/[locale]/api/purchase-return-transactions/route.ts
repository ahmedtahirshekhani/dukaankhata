import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import {
  getCollection,
  COLLECTIONS,
  toObjectId,
  isValidObjectId,
  setLastUpdated,
  updateUserLastActivity,
} from "@/lib/db/mongodb";
import {
  getTodayHTMLDate,
  parseSafeDate,
  toHTMLDateString,
} from "@/lib/date-utils";
import { requirePermission } from "@/lib/auth/rbac";
import { appendPartyLedgerEntry } from "@/lib/ledger/customer-ledger";
import { applyPurchaseReturnOutwardServer } from "@/lib/inventory/valuation-engine";
import {
  insertSplitCashTransactions,
  resolveStoredDocumentPayment,
  toStoredMethodId,
} from "@/lib/payment-methods/resolve-document-payment";

type PurchaseReturnItem = {
  id: string;
  productId?: string;
  itemName: string;
  quantity: number;
  rate: number;
  amount: number;
};

function sanitizeItems(items: unknown): PurchaseReturnItem[] {
  if (!Array.isArray(items)) return [];

  return items
    .map((raw, index) => {
      const item = raw as any;
      const productId = (item.productId || item.product_id || "").toString();
      const quantity =
        typeof item.quantity === "number"
          ? item.quantity
          : parseFloat(item.quantity ?? "0") || 0;
      const rate =
        typeof item.rate === "number"
          ? item.rate
          : parseFloat(item.rate ?? "0") || 0;
      const fallbackAmount = Number((quantity * rate).toFixed(2));
      const amount =
        typeof item.amount === "number"
          ? item.amount
          : parseFloat(item.amount ?? "0") || fallbackAmount;

      return {
        id: item.id?.toString() || `item-${index + 1}`,
        productId,
        itemName: (item.itemName || item.item_name || "").toString().trim(),
        quantity,
        rate,
        amount,
      };
    })
    .filter((item) => item.itemName && item.quantity > 0 && item.amount > 0);
}

export async function GET(req: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("purchase.view_purchase_return");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.max(1, Math.min(200, parseInt(searchParams.get("limit") || "10", 10)));
    const search = (searchParams.get("search") || "").trim();
    const partyId = searchParams.get("partyId");
    const paymentMethodId = searchParams.get("paymentMethod");
    const skip = (page - 1) * limit;

    const collection = await getCollection(COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS);

    const matchQuery: any = {
      user_id: toObjectId(user.id),
      is_deleted: { $ne: true },
      is_delete: { $nin: [1, true, "1"] },
    };

    if (partyId && partyId !== "all" && isValidObjectId(partyId)) {
      matchQuery.party_id = toObjectId(partyId);
    }

    if (paymentMethodId && paymentMethodId !== "all") {
      const methodValue =
        paymentMethodId === "cash" || paymentMethodId === "cheque"
          ? paymentMethodId
          : isValidObjectId(paymentMethodId)
            ? toObjectId(paymentMethodId)
            : paymentMethodId;
      matchQuery.$or = [
        { payment_method_id: methodValue },
        { "splits.method": paymentMethodId },
        { "splits.method": methodValue },
      ];
    }

    const pipeline: any[] = [
      { $match: matchQuery },
      {
        $lookup: {
          from: COLLECTIONS.PARTIES,
          localField: "party_id",
          foreignField: "_id",
          as: "party",
        },
      },
      { $unwind: { path: "$party", preserveNullAndEmptyArrays: true } },
    ];

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      pipeline.push({
        $match: {
          $or: [
            { return_number: { $regex: escaped, $options: "i" } },
            { bill_no: { $regex: escaped, $options: "i" } },
            { "party.name": { $regex: escaped, $options: "i" } },
          ],
        },
      });
    }

    const countPipeline = [...pipeline, { $count: "total" }];
    const countResult = await collection.aggregate(countPipeline).toArray();
    const totalRecords = countResult.length > 0 ? countResult[0].total : 0;
    const totalPages = Math.ceil(totalRecords / limit) || 1;

    pipeline.push({ $sort: { date: -1, created_at: -1, _id: -1 } });
    pipeline.push({ $skip: skip });
    pipeline.push({ $limit: limit });

    pipeline.push({
      $lookup: {
        from: COLLECTIONS.PAYMENT_METHODS,
        localField: "payment_method_id",
        foreignField: "_id",
        as: "paymentMethod",
      },
    });
    pipeline.push({
      $unwind: { path: "$paymentMethod", preserveNullAndEmptyArrays: true },
    });

    const items = await collection.aggregate(pipeline).toArray();

    const list = items.map((item) => {
      let pmName = "";
      if (item.payment_method_id === "cash") pmName = "Cash";
      else if (item.payment_method_id === "cheque") pmName = "Cheque";
      else pmName = item.paymentMethod?.bank_name ?? item.paymentMethod?.name ?? "";

      const totalAmt = Number(item.total_amount ?? item.return_amount ?? 0) || 0;
      const receivedAmt = Number(item.received_amount ?? 0) || 0;
      const balanceDue =
        item.balance_due ?? Number((totalAmt - receivedAmt).toFixed(2));

      return {
        id: item._id.toString(),
        returnNumber: item.return_number ?? "",
        partyId: item.party_id?.toString() ?? "",
        partyName: item.party?.name ?? item.party_name ?? "",
        items: Array.isArray(item.items) ? item.items : [],
        totalAmount: totalAmt,
        receivedAmount: receivedAmt,
        balanceDue,
        paymentMethodId: item.payment_method_id?.toString() ?? "",
        paymentMethodName: pmName,
        splits: Array.isArray(item.splits) ? item.splits : undefined,
        paymentRefNo: item.payment_ref_no ?? "",
        billNo: item.bill_no ?? "",
        billDate: item.bill_date ? toHTMLDateString(item.bill_date) : "",
        date: item.date
          ? typeof item.date === "string"
            ? item.date
            : new Date(item.date).toISOString()
          : "",
        return_date: item.return_date || item.date || "",
        created_at: item.created_at
          ? new Date(item.created_at).toISOString()
          : undefined,
        updated_at: item.updated_at
          ? new Date(item.updated_at).toISOString()
          : undefined,
      };
    });

    await updateUserLastActivity();
    return NextResponse.json({
      transactions: list,
      pagination: {
        totalRecords,
        totalPages,
        currentPage: page,
        limit,
      },
    });
  } catch (err: unknown) {
    console.error("purchase-return-transactions GET error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("purchase.create_purchase_return");
    if (!authCheck.allowed) return authCheck.response!;

    const body = await req.json();
    const partyId = (body?.partyId ?? body?.party_id ?? "").toString().trim();
    const returnNumber = (body?.returnNumber ?? body?.return_number ?? "")
      .toString()
      .trim();
    const localId = (body?.localId ?? body?.local_id ?? body?.id ?? "")
      .toString()
      .trim();
    const lineItems = sanitizeItems(body?.items);
    const totalAmount =
      typeof body?.totalAmount === "number"
        ? body.totalAmount
        : parseFloat(body?.totalAmount ?? body?.total_amount ?? "0") || 0;
    const resolvedPayment = await resolveStoredDocumentPayment({
      userId: user.id,
      body,
      amountKeys: ["receivedAmount", "received_amount", "paidAmount", "paid_amount"],
      requireAmount: false,
    });
    if (!resolvedPayment.ok) {
      return NextResponse.json({ error: resolvedPayment.error }, { status: 400 });
    }
    const receivedAmount = resolvedPayment.payment.amount || (
      typeof body?.receivedAmount === "number"
        ? body.receivedAmount
        : parseFloat(body?.receivedAmount ?? body?.received_amount ?? "0") || 0
    );
    const balanceDue = Number((totalAmount - receivedAmount).toFixed(2));
    const paymentMethodId = (
      resolvedPayment.payment.method ||
      body?.paymentMethodId ||
      body?.payment_method_id ||
      ""
    )
      .toString()
      .trim();
    const paymentRefNo = (body?.paymentRefNo ?? body?.payment_ref_no ?? "")
      .toString()
      .trim();
    const billNo = (body?.billNo ?? body?.bill_no ?? "").toString().trim();
    const billDateRaw = (body?.billDate ?? body?.bill_date ?? "")
      .toString()
      .trim();
    const dateStr = body?.date ?? body?.return_date ?? getTodayHTMLDate();

    if (!partyId || !isValidObjectId(partyId)) {
      return NextResponse.json(
        { error: "Valid party is required" },
        { status: 400 }
      );
    }

    if (!returnNumber) {
      return NextResponse.json(
        { error: "Debit note / return number is required" },
        { status: 400 }
      );
    }

    const isHardcodedMethod =
      paymentMethodId === "cash" || paymentMethodId === "cheque";
    if (
      !paymentMethodId ||
      (!isHardcodedMethod && !isValidObjectId(paymentMethodId))
    ) {
      return NextResponse.json(
        { error: "Valid payment method is required" },
        { status: 400 }
      );
    }

    if (totalAmount <= 0) {
      return NextResponse.json(
        { error: "Purchase return amount must be greater than 0" },
        { status: 400 }
      );
    }

    if (receivedAmount < 0 || receivedAmount > totalAmount) {
      return NextResponse.json(
        { error: "Received amount must be between 0 and total amount" },
        { status: 400 }
      );
    }

    if (lineItems.length === 0) {
      return NextResponse.json(
        { error: "At least one return item is required" },
        { status: 400 }
      );
    }

    const userObjId = toObjectId(user.id);
    const partyObjId = toObjectId(partyId);
    const collection = await getCollection(
      COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS
    );

    // Idempotency guard: prevent duplicate inserts on sync retries
    const existing = await collection.findOne({
      user_id: userObjId,
      is_deleted: { $ne: true },
      is_delete: { $nin: [1, true, "1"] },
      $or: [
        { return_number: returnNumber },
        ...(localId ? [{ local_id: localId }] : []),
      ],
    });

    if (existing) {
      return NextResponse.json(
        {
          id: existing._id.toString(),
          _id: existing._id.toString(),
          returnNumber: existing.return_number,
          partyId: existing.party_id?.toString() ?? partyId,
          items: existing.items ?? lineItems,
          totalAmount: existing.total_amount ?? totalAmount,
          receivedAmount: existing.received_amount ?? receivedAmount,
          balanceDue: existing.balance_due ?? balanceDue,
          paymentMethodId: existing.payment_method_id?.toString() ?? paymentMethodId,
          paymentRefNo: existing.payment_ref_no ?? paymentRefNo,
          billNo: existing.bill_no ?? billNo,
          billDate: existing.bill_date ? toHTMLDateString(existing.bill_date) : "",
          date: existing.date ? toHTMLDateString(existing.date) : "",
          alreadyExists: true,
        },
        { status: 200 }
      );
    }

    const date = parseSafeDate(dateStr);
    const billDate = billDateRaw ? parseSafeDate(billDateRaw) : null;
    const now = new Date();

    // Resolve party name for denormalized reference
    const partiesCollection = await getCollection(COLLECTIONS.PARTIES);
    const partyDoc = await partiesCollection.findOne(
      { _id: partyObjId, user_id: userObjId },
      { projection: { name: 1 } }
    );
    const partyName = partyDoc?.name || body?.partyName || body?.party_name || "";

    const newDoc = {
      user_id: userObjId,
      local_id: localId || null,
      return_number: returnNumber,
      party_id: partyObjId,
      party_name: partyName,
      items: lineItems.map((item) => ({
        ...item,
        costPrice: item.rate,
        cost_price: item.rate,
      })),
      total_amount: totalAmount,
      received_amount: receivedAmount,
      balance_due: balanceDue,
      return_amount: totalAmount,
      payment_method_id: toStoredMethodId(paymentMethodId),
      splits: resolvedPayment.payment.splits || [],
      payment_ref_no: paymentRefNo,
      bill_no: billNo,
      bill_date: billDate,
      date,
      return_date: date,
      is_delete: 0,
      is_deleted: false,
      created_at: now,
      updated_at: now,
    };

    const result = await collection.insertOne(newDoc);
    const insertedId = result.insertedId;

    if (!insertedId) {
      return NextResponse.json(
        { error: "Failed to create record" },
        { status: 500 }
      );
    }

    // 1. Apply outward stock deduction & inventory valuation (WAC / FIFO / Static)
    try {
      await applyPurchaseReturnOutwardServer({
        userId: user.id,
        returnId: insertedId.toString(),
        items: newDoc.items,
      });
    } catch (stockErr) {
      console.error("Failed to apply stock valuation on purchase return:", stockErr);
    }

    // 2. Party Ledger: Goods returned to vendor -> reduces payable / increases receivable (+totalAmount)
    try {
      await appendPartyLedgerEntry({
        userId: user.id,
        partyId,
        eventKey: `purchase_return_debit:${insertedId.toString()}`,
        eventType: "purchase_return_debit",
        eventSource: "party_transaction",
        eventSourceId: insertedId.toString(),
        amountDelta: totalAmount,
        effectiveAt: date,
        metadata: {
          reason: "purchase_return",
          return_number: returnNumber,
          payment_method_id: paymentMethodId,
        },
      });
    } catch (ledgerErr) {
      console.error("Error recording purchase return debit ledger entry:", ledgerErr);
    }

    // 3. Refund Received from vendor -> offsets debit (-receivedAmount) & adds cash/bank income
    if (receivedAmount > 0) {
      try {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId,
          eventKey: `purchase_return_refund_credit:${insertedId.toString()}`,
          eventType: "purchase_return_credit",
          eventSource: "party_transaction",
          eventSourceId: insertedId.toString(),
          amountDelta: -receivedAmount,
          effectiveAt: date,
          metadata: {
            reason: "purchase_return_refund",
            return_number: returnNumber,
            payment_method_id: paymentMethodId,
          },
        });

        await insertSplitCashTransactions({
          userId: user.id,
          orderId: insertedId,
          splits: resolvedPayment.splits,
          amountFallback: receivedAmount,
          methodFallback: paymentMethodId,
          category: "purchasing",
          type: "income",
          description: `Refund received for purchase return #${returnNumber}`,
          paymentDate: date,
        });
      } catch (refundErr) {
        console.error("Error recording purchase return refund:", refundErr);
      }
    }

    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: userObjId });
    await updateUserLastActivity();

    return NextResponse.json(
      {
        id: insertedId.toString(),
        _id: insertedId.toString(),
        returnNumber,
        partyId,
        partyName,
        items: newDoc.items,
        totalAmount,
        receivedAmount,
        balanceDue,
        paymentMethodId,
        paymentRefNo,
        billNo,
        billDate: billDate ? toHTMLDateString(billDate) : "",
        date: toHTMLDateString(date),
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error("purchase-return-transactions POST error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
