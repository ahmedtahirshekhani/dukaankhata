import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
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
import {
  appendPartyLedgerEntry,
  reconcilePartyBalanceServer,
} from "@/lib/ledger/customer-ledger";
import {
  applyPurchaseReturnOutwardServer,
  reversePurchaseReturnOutwardServer,
} from "@/lib/inventory/valuation-engine";
import {
  insertSplitCashTransactions,
  resolveStoredDocumentPayment,
  toStoredMethodId,
} from "@/lib/payment-methods/resolve-document-payment";

interface PurchaseReturnDoc {
  _id: ObjectId;
  user_id: ObjectId;
  local_id?: string | null;
  return_number?: string;
  party_id: ObjectId;
  party_name?: string;
  items?: Array<{
    id: string;
    productId?: string;
    itemName: string;
    quantity: number;
    rate: number;
    amount: number;
    costPrice?: number;
    cost_price?: number;
  }>;
  total_amount?: number;
  received_amount?: number;
  balance_due?: number;
  return_amount?: number;
  payment_method_id: ObjectId | string;
  payment_ref_no?: string;
  bill_no?: string;
  bill_date?: Date | null;
  date: Date;
  return_date?: Date | string | null;
  is_delete?: number;
  is_deleted?: boolean;
  created_at?: Date;
  updated_at?: Date;
}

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
        productId: (item.productId || item.product_id || "").toString(),
        itemName: (item.itemName || item.item_name || "").toString().trim(),
        quantity,
        rate,
        amount,
      };
    })
    .filter((item) => item.itemName && item.quantity > 0 && item.amount > 0);
}

async function findExistingPurchaseReturn(
  collection: any,
  userObjId: ObjectId,
  id: string,
  returnNumber?: string
): Promise<PurchaseReturnDoc | null> {
  const orConditions: any[] = [];
  if (id && isValidObjectId(id)) {
    orConditions.push({ _id: toObjectId(id) });
  }
  if (id) {
    orConditions.push({ local_id: id });
    orConditions.push({ return_number: id });
  }
  if (returnNumber) {
    orConditions.push({ return_number: returnNumber });
  }
  if (orConditions.length === 0) return null;

  return collection.findOne({
    user_id: userObjId,
    $or: orConditions,
  });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const authCheck = await requirePermission("purchase.view_purchase_return");
    if (!authCheck.allowed) return authCheck.response!;

    const collection = await getCollection<PurchaseReturnDoc>(
      COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS
    );
    const item = await findExistingPurchaseReturn(
      collection,
      toObjectId(user.id),
      params.id
    );

    if (!item || item.is_deleted || item.is_delete === 1) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const totalAmt = Number(item.total_amount ?? item.return_amount ?? 0) || 0;
    const receivedAmt = Number(item.received_amount ?? 0) || 0;
    const pmId = item.payment_method_id;

    await updateUserLastActivity();
    return NextResponse.json({
      id: item._id.toString(),
      returnNumber: item.return_number ?? "",
      partyId: item.party_id?.toString() ?? "",
      partyName: item.party_name ?? "",
      items: Array.isArray(item.items) ? item.items : [],
      totalAmount: totalAmt,
      receivedAmount: receivedAmt,
      balanceDue:
        item.balance_due ?? Number((totalAmt - receivedAmt).toFixed(2)),
      paymentMethodId: typeof pmId === "string" ? pmId : pmId?.toString() ?? "",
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
    });
  } catch (err: unknown) {
    console.error("purchase-return-transactions GET [id] error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const authCheck = await requirePermission("purchase.edit_purchase_return");
    if (!authCheck.allowed) return authCheck.response!;

    const body = await req.json();
    const partyId = (body?.partyId ?? body?.party_id ?? "").toString().trim();
    const returnNumber = (body?.returnNumber ?? body?.return_number ?? "")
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
    const collection = await getCollection<PurchaseReturnDoc>(
      COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS
    );

    const existing = await findExistingPurchaseReturn(
      collection,
      userObjId,
      params.id,
      returnNumber
    );

    if (!existing) {
      if (!isValidObjectId(params.id)) {
        return NextResponse.json({ message: "Local purchase return ignored" });
      }
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const date = parseSafeDate(dateStr);
    const billDate = billDateRaw ? parseSafeDate(billDateRaw) : null;
    const now = new Date();

    const partiesCollection = await getCollection(COLLECTIONS.PARTIES);
    const partyDoc = await partiesCollection.findOne(
      { _id: toObjectId(partyId), user_id: userObjId },
      { projection: { name: 1 } }
    );
    const partyName =
      partyDoc?.name || body?.partyName || body?.party_name || existing.party_name || "";

    const enrichedItems = lineItems.map((item) => ({
      ...item,
      costPrice: item.rate,
      cost_price: item.rate,
    }));

    const oldPartyId = existing.party_id?.toString();
    const oldItems = Array.isArray(existing.items) ? existing.items : [];
    const existingIdStr = existing._id.toString();

    // 1. Reverse old stock & valuation before updating the document
    try {
      await reversePurchaseReturnOutwardServer({
        userId: user.id,
        returnId: existingIdStr,
        items: oldItems,
      });
    } catch (revErr) {
      console.error("Failed to reverse old stock on purchase return update:", revErr);
    }

    await collection.updateOne(
      { _id: existing._id, user_id: userObjId },
      {
        $set: {
          return_number: returnNumber,
          party_id: toObjectId(partyId),
          party_name: partyName,
          items: enrichedItems,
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
          updated_at: now,
        },
      }
    );

    // 2. Apply new stock & valuation
    try {
      await applyPurchaseReturnOutwardServer({
        userId: user.id,
        returnId: existingIdStr,
        items: enrichedItems,
      });
    } catch (applyErr) {
      console.error("Failed to apply new stock on purchase return update:", applyErr);
    }

    // 3. Replace old ledger entries & reconcile party balances
    try {
      const ledgerCol = await getCollection(COLLECTIONS.PARTY_LEDGER_ENTRIES);
      await ledgerCol.deleteMany({
        user_id: userObjId,
        event_source_id: { $in: [existing._id, existingIdStr] },
        event_type: { $in: ["purchase_return_debit", "purchase_return_credit"] },
      });

      const revisionTag = now.getTime();
      await appendPartyLedgerEntry({
        userId: user.id,
        partyId,
        eventKey: `purchase_return_debit:${existingIdStr}:${revisionTag}`,
        eventType: "purchase_return_debit",
        eventSource: "party_transaction",
        eventSourceId: existingIdStr,
        amountDelta: totalAmount,
        effectiveAt: date,
        metadata: {
          reason: "purchase_return_update",
          return_number: returnNumber,
          payment_method_id: paymentMethodId,
        },
      });

      if (receivedAmount > 0) {
        await appendPartyLedgerEntry({
          userId: user.id,
          partyId,
          eventKey: `purchase_return_refund_credit:${existingIdStr}:${revisionTag}`,
          eventType: "purchase_return_credit",
          eventSource: "party_transaction",
          eventSourceId: existingIdStr,
          amountDelta: -receivedAmount,
          effectiveAt: date,
          metadata: {
            reason: "purchase_return_refund_update",
            return_number: returnNumber,
            payment_method_id: paymentMethodId,
          },
        });
      }

      if (oldPartyId && oldPartyId !== partyId) {
        await reconcilePartyBalanceServer(user.id, oldPartyId);
      }
      await reconcilePartyBalanceServer(user.id, partyId);
    } catch (ledgerErr) {
      console.error("Failed to update party ledger on purchase return edit:", ledgerErr);
    }

    // 4. Update linked Cash/Bank income transaction
    try {
      const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
      await transactionsCollection.deleteMany({
        user_id: userObjId,
        order_id: existing._id,
        category: "purchasing",
        type: "income",
      });

      if (receivedAmount > 0) {
        await insertSplitCashTransactions({
          userId: user.id,
          orderId: existing._id,
          splits: resolvedPayment.splits,
          amountFallback: receivedAmount,
          methodFallback: paymentMethodId,
          category: "purchasing",
          type: "income",
          description: `Refund received for purchase return #${returnNumber}`,
          paymentDate: date,
        });
      }
    } catch (txnErr) {
      console.error("Failed to update transaction on purchase return edit:", txnErr);
    }

    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: userObjId });
    await updateUserLastActivity();

    return NextResponse.json({
      id: existing._id.toString(),
      _id: existing._id.toString(),
      returnNumber,
      partyId,
      partyName,
      items: enrichedItems,
      totalAmount,
      receivedAmount,
      balanceDue,
      paymentMethodId,
      paymentRefNo,
      billNo,
      billDate: billDate ? toHTMLDateString(billDate) : "",
      date: toHTMLDateString(date),
    });
  } catch (err: unknown) {
    console.error("purchase-return-transactions PUT [id] error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const authCheck = await requirePermission("purchase.delete_purchase_return");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(req.url);
    const returnNumber = searchParams.get("return_number") || undefined;

    const userObjId = toObjectId(user.id);
    const collection = await getCollection<PurchaseReturnDoc>(
      COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS
    );

    const existing = await findExistingPurchaseReturn(
      collection,
      userObjId,
      params.id,
      returnNumber
    );

    if (!existing) {
      return NextResponse.json(
        { message: "Purchase return already deleted or not found", id: params.id },
        { status: 404 }
      );
    }

    if (existing.is_deleted || existing.is_delete === 1) {
      return NextResponse.json({
        message: "Purchase return already deleted",
        id: existing._id.toString(),
      });
    }

    const existingIdStr = existing._id.toString();

    // 1. Mark soft-deleted first so FIFO resequencing & balance reconciliation exclude it
    await collection.updateOne(
      { _id: existing._id, user_id: userObjId },
      {
        $set: {
          is_delete: 1,
          is_deleted: true,
          updated_at: new Date(),
        },
      }
    );

    // 2. Reverse stock & valuation (restore qty, WAC / FIFO batches)
    try {
      await reversePurchaseReturnOutwardServer({
        userId: user.id,
        returnId: existingIdStr,
        items: Array.isArray(existing.items) ? existing.items : [],
      });
    } catch (stockErr) {
      console.error("Failed to reverse stock on purchase return delete:", stockErr);
    }

    // 3. Remove ledger entries & reconcile party balance
    try {
      const ledgerCol = await getCollection(COLLECTIONS.PARTY_LEDGER_ENTRIES);
      await ledgerCol.deleteMany({
        user_id: userObjId,
        event_source_id: { $in: [existing._id, existingIdStr] },
        event_type: { $in: ["purchase_return_debit", "purchase_return_credit"] },
      });

      if (existing.party_id) {
        await reconcilePartyBalanceServer(user.id, existing.party_id.toString());
      }
    } catch (ledgerErr) {
      console.error("Failed to reverse ledger on purchase return delete:", ledgerErr);
    }

    // 4. Delete linked Cash/Bank income transaction
    try {
      const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
      await transactionsCollection.deleteMany({
        user_id: userObjId,
        order_id: existing._id,
        category: "purchasing",
        type: "income",
      });
    } catch (txnErr) {
      console.error("Failed to delete transaction on purchase return delete:", txnErr);
    }

    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: userObjId });
    await updateUserLastActivity();

    return NextResponse.json({
      message: "Purchase return deleted successfully",
      id: existing._id.toString(),
    });
  } catch (err: unknown) {
    console.error("purchase-return-transactions DELETE [id] error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
