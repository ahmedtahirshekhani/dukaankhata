// src/app/[locale]/api/expenses/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import {
  COLLECTIONS,
  getCollection,
  toObjectId,
  isValidObjectId,
  setLastUpdated,
  updateUserLastActivity,
} from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";
import { parseSafeDate, toHTMLDateString } from "@/lib/date-utils";
import { requirePermission } from "@/lib/auth/rbac";

type ExpenseItemInput = {
  id?: string;
  category?: string;
  itemName?: string;
  qty?: number | string;
  rate?: number | string;
  amount?: number | string;
  paymentMethodId?: string;
  payment_method_id?: string;
  paymentMethodName?: string;
  payment_method_name?: string;
};

export async function GET(request: Request) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("expenses.view");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "10");
    const skip = (page - 1) * limit;

    const expensesCollection = await getCollection(COLLECTIONS.EXPENSES);
    const pmCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);
    const userId = toObjectId(user.id);

    const query = { user_id: userId };

    const [categoriesRaw, itemNamesRaw, expenseRows, totalCount, paymentMethodsDocs] =
      await Promise.all([
        expensesCollection.distinct("category", { user_id: userId }),
        expensesCollection.distinct("item_name", { user_id: userId }),
        expensesCollection
          .find(query)
          .sort({ date: -1, created_at: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .toArray(),
        expensesCollection.countDocuments(query),
        pmCollection.find({ user_id: userId }).toArray(),
      ]);

    const pmMap = new Map<string, string>(
      paymentMethodsDocs.map((pm: any) => [
        pm._id.toString(),
        pm.bank_name || pm.name || "",
      ]),
    );
    const defaultCashDoc = paymentMethodsDocs.find(
      (pm: any) =>
        pm.is_default ||
        String(pm.bank_name || pm.name || "").toLowerCase().includes("cash"),
    );
    const defaultCashName =
      defaultCashDoc?.bank_name || defaultCashDoc?.name || "Cash in Hand";

    const categories = categoriesRaw
      .filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      )
      .sort((a, b) => a.localeCompare(b));

    const items = itemNamesRaw
      .filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0,
      )
      .sort((a, b) => a.localeCompare(b));

    const expenses = expenseRows.map((row: any) => {
      const isStockAdj =
        row.source_type === "stock_adjustment" ||
        String(row.category || "").trim().toLowerCase() === "stock adjustment";
      const pmIdStr = isStockAdj
        ? ""
        : row.payment_method_id?.toString() || "cash";
      const pmName = isStockAdj
        ? ""
        : row.payment_method_name ||
          pmMap.get(pmIdStr) ||
          (pmIdStr.toLowerCase() === "cash"
            ? defaultCashName
            : pmIdStr.toLowerCase() === "cheque"
              ? "Cheque"
              : defaultCashName);

      return {
        id: row._id.toString(),
        expenseNumber: row.expense_number ?? "",
        date: row.date
          ? toHTMLDateString(row.date)
          : row.created_at
            ? toHTMLDateString(row.created_at)
            : "",
        category: row.category ?? "",
        itemName: row.item_name ?? row.description ?? "",
        qty: Number(row.qty ?? 0),
        rate: Number(row.rate ?? 0),
        amount: Number(row.amount ?? 0),
        paymentMethodId: pmIdStr,
        paymentMethodName: pmName,
        sourceType: row.source_type || (isStockAdj ? "stock_adjustment" : undefined),
        isStockAdjustment: isStockAdj,
      };
    });

    const totalPages = Math.ceil(totalCount / limit);

    await updateUserLastActivity();
    return NextResponse.json({
      categories,
      items,
      expenses,
      totalCount,
      totalPages,
      currentPage: page,
    });
  } catch (err) {
    console.error("expenses GET error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("expenses.create");
    if (!authCheck.allowed) return authCheck.response!;

    const body = await req.json();
    const expenseNumber = String(body?.expenseNumber ?? "").trim();
    const dateInput = String(body?.date ?? "").trim();
    const lineItems = Array.isArray(body?.items)
      ? (body.items as ExpenseItemInput[])
      : [];

    if (!expenseNumber) {
      return NextResponse.json(
        { error: "Expense number is required" },
        { status: 400 },
      );
    }

    if (!dateInput) {
      return NextResponse.json({ error: "Date is required" }, { status: 400 });
    }

    if (lineItems.length === 0) {
      return NextResponse.json(
        { error: "At least one expense item is required" },
        { status: 400 },
      );
    }

    const expenseDate = parseSafeDate(dateInput);
    const now = new Date();
    const userId = toObjectId(user.id);
    const bodyPmId = String(body?.paymentMethodId ?? body?.payment_method_id ?? "").trim();
    const bodyPmName = String(body?.paymentMethodName ?? body?.payment_method_name ?? "").trim();

    const pmCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);

    const resolvePaymentMethod = async (rawId: string, rawName: string) => {
      const pmIdStr = rawId || "cash";
      const isHardcoded = pmIdStr.toLowerCase() === "cash" || pmIdStr.toLowerCase() === "cheque";
      if (!isHardcoded && !isValidObjectId(pmIdStr)) {
        throw new Error("Valid payment method is required");
      }
      let storedId: ObjectId | string = isHardcoded ? pmIdStr.toLowerCase() : toObjectId(pmIdStr);
      let resolvedName = rawName;
      if (!isHardcoded && isValidObjectId(pmIdStr)) {
        const pmDoc = await pmCollection.findOne({ _id: toObjectId(pmIdStr), user_id: userId });
        if (pmDoc) {
          resolvedName = pmDoc.bank_name || pmDoc.name || resolvedName;
        }
      } else if (!resolvedName) {
        resolvedName = pmIdStr.toLowerCase() === "cheque" ? "Cheque" : "Cash in Hand";
      }
      return { storedId, pmIdStr, resolvedName };
    };

    const documents: any[] = [];
    const amountByMethod = new Map<string, number>();

    for (const item of lineItems) {
      const category = String(item.category ?? "").trim();
      const itemName = String(item.itemName ?? "").trim();
      const qty = Number(item.qty ?? 0);
      const rate = Number(item.rate ?? 0);
      const amountFromBody = Number(item.amount ?? 0);
      const amount = amountFromBody > 0 ? amountFromBody : qty * rate;

      if (!category || !itemName || qty <= 0 || rate < 0 || amount <= 0) {
        throw new Error(
          "Each expense item must have category, item name, qty, rate, and amount",
        );
      }

      const rawItemPmId = String(item.paymentMethodId ?? item.payment_method_id ?? bodyPmId).trim();
      const rawItemPmName = String(item.paymentMethodName ?? item.payment_method_name ?? bodyPmName).trim();
      const { storedId, pmIdStr, resolvedName } = await resolvePaymentMethod(rawItemPmId, rawItemPmName);

      amountByMethod.set(pmIdStr, (amountByMethod.get(pmIdStr) || 0) + amount);

      documents.push({
        _id:
          item.id && isValidObjectId(item.id)
            ? toObjectId(item.id)
            : new ObjectId(),
        user_id: userId,
        expense_number: expenseNumber,
        date: expenseDate,
        created_at: now,
        updated_at: now,
        category,
        item_name: itemName,
        description: itemName,
        qty,
        rate,
        amount,
        payment_method_id: storedId,
        payment_method_name: resolvedName,
      });
    }

    // Validate available balance per selected payment method on server
    const { getServerPaymentMethodBalance } = await import("@/lib/payment-methods/balance-check");
    for (const [pmIdStr, reqAmount] of Array.from(amountByMethod.entries())) {
      const serverBalance = await getServerPaymentMethodBalance({
        userId: user.id,
        paymentMethodId: pmIdStr,
      });
      if (reqAmount > serverBalance) {
        return NextResponse.json(
          {
            error: "insufficient_balance",
            message: `Insufficient balance in selected payment method. Available: Rs. ${serverBalance.toFixed(2)}, Required: Rs. ${reqAmount.toFixed(2)}`,
            availableBalance: serverBalance,
            requiredAmount: reqAmount,
          },
          { status: 400 },
        );
      }
    }

    const expensesCollection = await getCollection(COLLECTIONS.EXPENSES);
    const insertResult = await expensesCollection.insertMany(documents);

    // ✅ Update user's last activity
    const usersCollection = await getCollection(COLLECTIONS.USERS);
    await setLastUpdated(usersCollection, { _id: toObjectId(user.id) });

    await updateUserLastActivity();
    return NextResponse.json({
      expenseNumber,
      insertedCount: insertResult.insertedCount,
      totalAmount: documents.reduce((sum, item) => sum + item.amount, 0),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Server error";
    const status = message.includes("must have") ? 400 : 500;
    console.error("expenses POST error", err);
    return NextResponse.json({ error: message }, { status });
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
