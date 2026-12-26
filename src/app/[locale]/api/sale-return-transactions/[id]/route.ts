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
import { appendCustomerLedgerEntry, reconcilePartyBalanceServer } from "@/lib/ledger/customer-ledger";
import { getTodayHTMLDate, parseSafeDate, toHTMLDateString } from "@/lib/date-utils";
import { requirePermission } from "@/lib/auth/rbac";
import {
  assertOutgoingSplitBalances,
  insertSplitCashTransactions,
  resolveStoredDocumentPayment,
  toStoredMethodId,
} from "@/lib/payment-methods/resolve-document-payment";

interface SaleReturnDoc {
  _id: ObjectId;
  user_id: ObjectId;
  return_number?: string;
  customer_id: ObjectId;
  items?: Array<{
    id: string;
    productId?: string;
    itemName: string;
    quantity: number;
    rate: number;
    amount: number;
  }>;
  total_amount?: number;
  paid_amount?: number;
  balance_due?: number;
  payment_amount: number;
  payment_method_id: ObjectId | string;
  payment_ref_no?: string;
  invoice_no?: string;
  invoice_date?: Date | null;
  date: Date;
  return_date?: Date | string | null;
  created_at?: Date;
  updated_at?: Date;
}

type SaleReturnItem = {
  id: string;
  productId?: string;
  itemName: string;
  quantity: number;
  rate: number;
  amount: number;
};

function sanitizeItems(items: unknown): SaleReturnItem[] {
  if (!Array.isArray(items)) return [];

  return items
    .map((raw, index) => {
      const item = raw as {
        id?: string;
        productId?: string;
        itemName?: string;
        quantity?: number | string;
        rate?: number | string;
        amount?: number | string;
      };
      const quantity =
        typeof item.quantity === "number"
          ? item.quantity
          : parseFloat(item.quantity ?? "0") || 0;
      const rate =
        typeof item.rate === "number" ? item.rate : parseFloat(item.rate ?? "0") || 0;
      const fallbackAmount = Number((quantity * rate).toFixed(2));
      const amount =
        typeof item.amount === "number"
          ? item.amount
          : parseFloat(item.amount ?? "0") || fallbackAmount;

      return {
        id: item.id?.toString() || `item-${index + 1}`,
        productId: item.productId?.toString() || "",
        itemName: item.itemName?.toString().trim() || "",
        quantity,
        rate,
        amount,
      };
    })
    .filter((item) => item.itemName && item.amount > 0);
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
    const authCheck = await requirePermission("sales.view_sale_return");
    if (!authCheck.allowed) return authCheck.response!;

    const id = params.id;
    if (!isValidObjectId(id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const collection = await getCollection<SaleReturnDoc>(
      COLLECTIONS.SALE_RETURN_TRANSACTIONS
    );

    const item = await collection.findOne({
      _id: toObjectId(id),
      user_id: toObjectId(user.id),
    });

    if (!item) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const pmId = item.payment_method_id;
    await updateUserLastActivity();
    return NextResponse.json({
      id: item._id.toString(),
      returnNumber: item.return_number ?? "",
      customerId: item.customer_id.toString(),
      items: Array.isArray(item.items) ? item.items : [],
      totalAmount: item.total_amount ?? item.payment_amount ?? 0,
      paidAmount: item.paid_amount ?? 0,
      balanceDue:
        item.balance_due ??
        Number(
          (
            (item.total_amount ?? item.payment_amount ?? 0) -
            (item.paid_amount ?? 0)
          ).toFixed(2)
        ),
      paymentAmount: item.payment_amount ?? item.total_amount ?? 0,
      paymentMethodId: typeof pmId === "string" ? pmId : pmId.toString(),
      paymentRefNo: item.payment_ref_no ?? "",
      invoiceNo: item.invoice_no ?? "",
      invoiceDate: item.invoice_date
        ? toHTMLDateString(item.invoice_date)
        : "",
      date: item.date ? (typeof item.date === "string" ? item.date : new Date(item.date).toISOString()) : "",
      return_date: item.return_date || item.date || "",
      created_at: item.created_at ? new Date(item.created_at).toISOString() : undefined,
      updated_at: item.updated_at ? new Date(item.updated_at).toISOString() : undefined,
    });
  } catch (err: unknown) {
    console.error("sale-return-transactions GET [id] error", err);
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
    const authCheck = await requirePermission("sales.edit_sale_return");
    if (!authCheck.allowed) return authCheck.response!;

    const id = params.id;
    if (!isValidObjectId(id)) {
      return NextResponse.json({ message: "Local sale return ignored" });
    }

    const body = await req.json();
    const customerId = body?.customerId ?? body?.customer_id ?? "";
    const returnNumber = (body?.returnNumber ?? body?.return_number ?? "").toString().trim();
    const lineItems = sanitizeItems(body?.items);
    const totalAmount =
      typeof body?.totalAmount === "number"
        ? body.totalAmount
        : parseFloat(body?.totalAmount) || 0;
    const paymentAmount = totalAmount;
    const resolvedPayment = await resolveStoredDocumentPayment({
      userId: user.id,
      body,
      requireAmount: false,
    });
    if (!resolvedPayment.ok) {
      return NextResponse.json({ error: resolvedPayment.error }, { status: 400 });
    }
    const paidAmount = resolvedPayment.payment.amount || (
      typeof body?.paidAmount === "number"
        ? body.paidAmount
        : parseFloat(body?.paidAmount) || 0
    );
    const balanceDue = Number((paymentAmount - paidAmount).toFixed(2));
    const paymentMethodId = resolvedPayment.payment.method || body?.paymentMethodId || body?.payment_method_id || "";
    const paymentRefNo = (body?.paymentRefNo ?? body?.payment_ref_no ?? "")
      .toString()
      .trim();
    const invoiceNo = (body?.invoiceNo ?? body?.invoice_no ?? "").toString().trim();
    const invoiceDateRaw = (body?.invoiceDate ?? body?.invoice_date ?? "")
      .toString()
      .trim();
    const dateStr = body?.date ?? getTodayHTMLDate();

    if (!customerId || !isValidObjectId(customerId)) {
      return NextResponse.json(
        { error: "Valid customer is required" },
        { status: 400 }
      );
    }

    if (!returnNumber) {
      return NextResponse.json(
        { error: "Return number is required" },
        { status: 400 }
      );
    }

    const isHardcodedMethod = paymentMethodId === "cash" || paymentMethodId === "cheque";
    if (!paymentMethodId || (!isHardcodedMethod && !isValidObjectId(paymentMethodId))) {
      return NextResponse.json(
        { error: "Valid payment method is required" },
        { status: 400 }
      );
    }

    if (paymentAmount <= 0) {
      return NextResponse.json(
        { error: "Sale return amount must be greater than 0" },
        { status: 400 }
      );
    }

    if (paidAmount < 0 || paidAmount > paymentAmount) {
      return NextResponse.json(
        { error: "Paid amount must be between 0 and total amount" },
        { status: 400 }
      );
    }

    if (lineItems.length === 0) {
      return NextResponse.json(
        { error: "At least one return item is required" },
        { status: 400 }
      );
    }

    const date = parseSafeDate(dateStr);
    const invoiceDate = invoiceDateRaw ? parseSafeDate(invoiceDateRaw) : null;

    const collection = await getCollection<SaleReturnDoc>(
      COLLECTIONS.SALE_RETURN_TRANSACTIONS
    );

    const existing = await collection.findOne({
      _id: toObjectId(id),
      user_id: toObjectId(user.id),
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (paidAmount > 0) {
      const balanceCheck = await assertOutgoingSplitBalances({
        userId: user.id,
        splits: resolvedPayment.splits.length > 0
          ? resolvedPayment.splits
          : [{ method: (paymentMethodId || existing.payment_method_id || "cash").toString(), amount: paidAmount }],
        excludeSource: existing,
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

    // Ledger adjustments (reverse old, apply new)
    const oldCustomerId = existing.customer_id?.toString();
    const oldAmount = existing.payment_amount ?? 0;
    const oldPaidAmount = existing.paid_amount ?? 0;
    const newCustomerId = customerId;

    const { adjustStock } = await import('@/lib/db/stock-manager');
    // Revert old stock
    if (existing.items && Array.isArray(existing.items)) {
      for (const item of existing.items) {
        if (item.productId) await adjustStock(item.productId, user.id, -(item.quantity || 0));
      }
    }
    // Delete old inventory batches for this sale return
    try {
      const batchesCollection = await getCollection(COLLECTIONS.INVENTORY_BATCHES);
      await batchesCollection.deleteMany({
        user_id: toObjectId(user.id),
        source_id: id.toString(),
      });
    } catch (bErr) {
      console.error("Failed to delete old batches on sale return update:", bErr);
    }

    // Apply new stock and re-inward batches at Current Cost Rate
    if (lineItems && Array.isArray(lineItems)) {
      const { reInwardBatchOnSaleReturnServer, resequenceProductFIFOBatchesServer } = await import('@/lib/inventory/valuation-engine');
      const productsColl = await getCollection(COLLECTIONS.PRODUCTS);
      for (const item of lineItems) {
        if (item.productId) {
          const retQty = item.quantity || 0;
          await adjustStock(item.productId, user.id, retQty);
          if (retQty > 0) {
            try {
              const productDoc = await productsColl.findOne(
                { _id: toObjectId(item.productId) },
                { projection: { cost_price: 1, purchase_price: 1 } }
              );
              const costPrice = Number((productDoc as any)?.cost_price) || Number((productDoc as any)?.purchase_price) || Number((item as any).costPrice) || 0;
              (item as any).costPrice = costPrice;
              (item as any).cost_price = costPrice;

              await reInwardBatchOnSaleReturnServer({
                userId: user.id,
                returnId: id.toString(),
                returnNumber: existing.return_number || "SR",
                productId: item.productId,
                quantity: retQty,
                costPrice,
                returnDate: date,
              });

              await resequenceProductFIFOBatchesServer({
                userId: user.id,
                productId: item.productId,
              });
            } catch (retBatchErr) {
              console.error("Failed to re-inward batch on sale return update:", retBatchErr);
            }
          }
        }
      }
    }

    if (oldCustomerId && isValidObjectId(oldCustomerId)) {
      if (oldAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId: oldCustomerId,
          eventKey: `sale_return_update_reversal_credit:${id}:${oldCustomerId}:${oldAmount}:${new Date(existing.date).getTime()}`,
          eventType: "sale_return_credit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: oldAmount,
          effectiveAt: new Date(),
          metadata: {
            reason: "sale_return_update_reversal",
            transaction_id: id,
          },
        });
      }
      if (oldPaidAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId: oldCustomerId,
          eventKey: `sale_return_update_reversal_debit:${id}:${oldCustomerId}:${oldPaidAmount}:${new Date(existing.date).getTime()}`,
          eventType: "sale_return_debit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: -oldPaidAmount,
          effectiveAt: new Date(),
          metadata: {
            reason: "sale_return_update_reversal_refund",
            transaction_id: id,
          },
        });
        
        // Remove old refund transaction from transactions collection
        const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
        await transactionsCollection.deleteMany({ order_id: toObjectId(id) });
      }
    }

    if (newCustomerId && isValidObjectId(newCustomerId)) {
      if (paymentAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId: newCustomerId,
          eventKey: `sale_return_update_apply_credit:${id}:${newCustomerId}:${paymentAmount}:${date.getTime()}`,
          eventType: "sale_return_credit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: -paymentAmount,
          effectiveAt: date,
          metadata: {
            reason: "sale_return_update_apply",
            transaction_id: id,
          },
        });
      }
      if (paidAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId: newCustomerId,
          eventKey: `sale_return_update_apply_debit:${id}:${newCustomerId}:${paidAmount}:${date.getTime()}`,
          eventType: "sale_return_debit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: paidAmount,
          effectiveAt: date,
          metadata: {
            reason: "sale_return_update_apply_refund",
            transaction_id: id,
          },
        });
        
        // Add new refund transaction
        await insertSplitCashTransactions({
          userId: user.id,
          orderId: toObjectId(id),
          splits: resolvedPayment.splits,
          amountFallback: paidAmount,
          methodFallback: paymentMethodId.toString(),
          category: "selling",
          type: "expense",
          description: `Refund for sale return #${returnNumber}`,
          paymentDate: date,
        });
      }
    }

    // ✅ Use setLastUpdated helper instead of manual $set
    const filter = { _id: toObjectId(id), user_id: toObjectId(user.id) };
    const updateData = {
      return_number: returnNumber,
      customer_id: toObjectId(customerId),
      items: lineItems,
      total_amount: paymentAmount,
      paid_amount: paidAmount,
      balance_due: balanceDue,
      payment_amount: paymentAmount,
      payment_method_id: toStoredMethodId(paymentMethodId),
      splits: resolvedPayment.payment.splits || [],
      payment_ref_no: paymentRefNo,
      invoice_no: invoiceNo,
      invoice_date: invoiceDate,
      date,
    };

    const updateResult = await setLastUpdated(collection, filter, updateData);

    if (updateResult.matchedCount === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    // Fetch updated document
    const updated = await collection.findOne(filter);
    if (!updated) {
      return NextResponse.json({ error: "Not found after update" }, { status: 404 });
    }

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    const pmId = updated.payment_method_id;
    await updateUserLastActivity();
    return NextResponse.json({
      id: updated._id.toString(),
      returnNumber: updated.return_number ?? "",
      customerId: updated.customer_id.toString(),
      items: Array.isArray(updated.items) ? updated.items : [],
      totalAmount: updated.total_amount ?? updated.payment_amount ?? 0,
      paidAmount: updated.paid_amount ?? 0,
      balanceDue:
        updated.balance_due ??
        Number(
          (
            (updated.total_amount ?? updated.payment_amount ?? 0) -
            (updated.paid_amount ?? 0)
          ).toFixed(2)
        ),
      paymentAmount: updated.payment_amount ?? updated.total_amount ?? 0,
      paymentMethodId: typeof pmId === "string" ? pmId : pmId.toString(),
      paymentRefNo: updated.payment_ref_no ?? "",
      invoiceNo: updated.invoice_no ?? "",
      invoiceDate: updated.invoice_date
        ? toHTMLDateString(updated.invoice_date)
        : "",
      date: toHTMLDateString(updated.date),
    });
  } catch (err: unknown) {
    console.error("sale-return-transactions PUT [id] error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const authCheck = await requirePermission("sales.delete_sale_return");
    if (!authCheck.allowed) return authCheck.response!;

    const id = params.id;
    if (!isValidObjectId(id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const collection = await getCollection<SaleReturnDoc>(
      COLLECTIONS.SALE_RETURN_TRANSACTIONS
    );

    const existing = await collection.findOne({
      _id: toObjectId(id),
      user_id: toObjectId(user.id),
    });

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const customerId = existing.customer_id?.toString();
    const paymentAmount = existing.payment_amount ?? 0;
    const paidAmount = existing.paid_amount ?? 0;

    const { adjustStock } = await import('@/lib/db/stock-manager');
    // Revert stock
    if (existing.items && Array.isArray(existing.items)) {
      for (const item of existing.items) {
        if (item.productId) await adjustStock(item.productId, user.id, -(item.quantity || 0));
      }
    }

    // Delete inventory batches created by this sale return
    try {
      const batchesCollection = await getCollection(COLLECTIONS.INVENTORY_BATCHES);
      await batchesCollection.deleteMany({
        user_id: toObjectId(user.id),
        source_id: id.toString(),
      });
    } catch (delBatchErr) {
      console.error("Failed to delete inventory batches for sale return:", delBatchErr);
    }

    if (customerId && isValidObjectId(customerId)) {
      if (paymentAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId,
          eventKey: `sale_return_delete_reversal_credit:${id}:${customerId}:${paymentAmount}:${new Date(existing.date).getTime()}`,
          eventType: "sale_return_credit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: paymentAmount,
          effectiveAt: new Date(),
          metadata: {
            reason: "sale_return_delete_reversal",
            transaction_id: id,
          },
        });
      }
      if (paidAmount > 0) {
        await appendCustomerLedgerEntry({
          userId: user.id,
          customerId,
          eventKey: `sale_return_delete_reversal_debit:${id}:${customerId}:${paidAmount}:${new Date(existing.date).getTime()}`,
          eventType: "sale_return_debit",
          eventSource: "party_transaction",
          eventSourceId: id,
          amountDelta: -paidAmount,
          effectiveAt: new Date(),
          metadata: {
            reason: "sale_return_delete_reversal_refund",
            transaction_id: id,
          },
        });
        
        // Remove refund transaction from transactions collection
        const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
        await transactionsCollection.deleteMany({ order_id: toObjectId(id) });
      }
    }

    const result = await collection.deleteOne({
      _id: toObjectId(id),
      user_id: toObjectId(user.id),
    });

    if (result.deletedCount === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    if (customerId) {
      try {
        await reconcilePartyBalanceServer(user.id, customerId);
      } catch (recErr) {
        console.error("Error reconciling party balance on sale return delete:", recErr);
      }
    }

    // ✅ Update user's last activity after deletion
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({ message: "Deleted successfully" });
  } catch (err: unknown) {
    console.error("sale-return-transactions DELETE [id] error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";