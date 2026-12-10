//api/expenses/[id]/route.ts
// src/app/[locale]/api/expenses/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { COLLECTIONS, getCollection, isValidObjectId, toObjectId, setLastUpdated, updateUserLastActivity } from "@/lib/db/mongodb";
import { parseSafeDate } from "@/lib/date-utils";
import { requirePermission } from "@/lib/auth/rbac";

type Params = {
  params: {
    id: string;
  };
};

export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("expenses.edit");
    if (!authCheck.allowed) return authCheck.response!;

    const id = params.id;
    if (!id || !isValidObjectId(id)) {
      return NextResponse.json({ error: "Invalid expense id" }, { status: 400 });
    }

    const body = await req.json();
    const expenseNumber = String(body?.expenseNumber ?? "").trim();
    const dateInput = String(body?.date ?? "").trim();
    const category = String(body?.category ?? "").trim();
    const itemName = String(body?.itemName ?? "").trim();
    const qty = Number(body?.qty ?? 0);
    const rate = Number(body?.rate ?? 0);
    const amount = Number((qty * rate).toFixed(2));
    const rawPmId = String(body?.paymentMethodId ?? body?.payment_method_id ?? "").trim();
    const rawPmName = String(body?.paymentMethodName ?? body?.payment_method_name ?? "").trim();

    if (!expenseNumber || !dateInput || !category || !itemName || qty <= 0 || rate < 0 || amount <= 0) {
      return NextResponse.json(
        { error: "Expense number, date, category, item name, qty and rate are required" },
        { status: 400 }
      );
    }

    const expensesCollection = await getCollection(COLLECTIONS.EXPENSES);
    const userIdObj = toObjectId(user.id);
    const filter = {
      _id: toObjectId(id),
      user_id: userIdObj,
    };

    const existing = await expensesCollection.findOne(filter);
    if (!existing) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    // Block editing Stock Adjustment auto-generated expenses
    if (
      existing.source_type === "stock_adjustment" ||
      String(existing.category || "").trim().toLowerCase() === "stock adjustment"
    ) {
      return NextResponse.json(
        {
          error: "stock_adjustment_locked",
          message: "Stock adjustment expenses cannot be edited directly.",
        },
        { status: 403 }
      );
    }

    const pmIdStr = rawPmId || existing.payment_method_id?.toString() || "cash";
    const isHardcoded = pmIdStr.toLowerCase() === "cash" || pmIdStr.toLowerCase() === "cheque";
    if (!isHardcoded && !isValidObjectId(pmIdStr)) {
      return NextResponse.json({ error: "Valid payment method is required" }, { status: 400 });
    }

    let resolvedPmName = rawPmName;
    if (!isHardcoded && isValidObjectId(pmIdStr)) {
      const pmCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);
      const pmDoc = await pmCollection.findOne({ _id: toObjectId(pmIdStr), user_id: userIdObj });
      if (pmDoc) {
        resolvedPmName = pmDoc.bank_name || pmDoc.name || resolvedPmName;
      }
    } else if (!resolvedPmName) {
      resolvedPmName = pmIdStr.toLowerCase() === "cheque" ? "Cheque" : "Cash in Hand";
    }

    // Check available balance excluding previous expense deduction on same payment method
    const { getServerPaymentMethodBalance } = await import("@/lib/payment-methods/balance-check");
    const serverBalance = await getServerPaymentMethodBalance({
      userId: user.id,
      paymentMethodId: pmIdStr,
      excludeTransaction: {
        amount: Number(existing.amount) || 0,
        paymentMethodId: existing.payment_method_id?.toString() || "cash",
      },
    });

    if (amount > serverBalance) {
      return NextResponse.json(
        {
          error: "insufficient_balance",
          message: `Insufficient balance in selected payment method. Available: Rs. ${serverBalance.toFixed(2)}, Required: Rs. ${amount.toFixed(2)}`,
          availableBalance: serverBalance,
          requiredAmount: amount,
        },
        { status: 400 }
      );
    }

    const updateData = {
      expense_number: expenseNumber,
      date: parseSafeDate(dateInput),
      category,
      item_name: itemName,
      description: itemName,
      qty,
      rate,
      amount,
      payment_method_id: isHardcoded ? pmIdStr.toLowerCase() : toObjectId(pmIdStr),
      payment_method_name: resolvedPmName,
    };

    // ✅ Use setLastUpdated helper
    const updateResult = await setLastUpdated(expensesCollection, filter, updateData);

    if (updateResult.matchedCount === 0) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("expense PUT error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("expenses.delete");
    if (!authCheck.allowed) return authCheck.response!;

    const id = params.id;
    if (!id || !isValidObjectId(id)) {
      return NextResponse.json({ error: "Invalid expense id" }, { status: 400 });
    }

    const expensesCollection = await getCollection(COLLECTIONS.EXPENSES);
    const filter = {
      _id: toObjectId(id),
      user_id: toObjectId(user.id),
    };

    const existing = await expensesCollection.findOne(filter);
    if (!existing) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    // Block deleting Stock Adjustment auto-generated expenses
    if (
      existing.source_type === "stock_adjustment" ||
      String(existing.category || "").trim().toLowerCase() === "stock adjustment"
    ) {
      return NextResponse.json(
        {
          error: "stock_adjustment_locked",
          message: "Stock adjustment expenses cannot be deleted directly.",
        },
        { status: 403 }
      );
    }

    const deleteResult = await expensesCollection.deleteOne(filter);

    if (deleteResult.deletedCount === 0) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    // ✅ Update user's last activity after deletion
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("expense DELETE error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";