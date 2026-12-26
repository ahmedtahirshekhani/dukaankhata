import { COLLECTIONS, getCollection, isValidObjectId, toObjectId } from "@/lib/db/mongodb";
import { getServerPaymentMethodBalance } from "@/lib/payment-methods/balance-check";
import {
  buildStoredDocumentPayment,
  getPaymentSplits,
  type PaymentSplit,
  type StoredDocumentPayment,
} from "@/lib/payment-methods/payment-splits";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function toStoredMethodId(method: string) {
  if (method === "cash" || method === "cheque") return method;
  if (isValidObjectId(method)) return toObjectId(method);
  return method;
}

export async function resolvePaymentMethodId(
  userId: string,
  rawValue: unknown,
): Promise<string | null> {
  if (typeof rawValue !== "string" && typeof rawValue !== "number") {
    if (rawValue && typeof rawValue === "object" && "toString" in rawValue) {
      return resolvePaymentMethodId(userId, String(rawValue));
    }
    return null;
  }

  const value = String(rawValue).trim();
  if (!value) return null;

  const lower = value.toLowerCase();
  if (lower === "cash" || lower === "cheque") return lower;
  if (isValidObjectId(value)) return value;

  const paymentMethodCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);
  const methodDoc = await paymentMethodCollection.findOne(
    {
      user_id: toObjectId(userId),
      bank_name: { $regex: new RegExp(`^${escapeRegex(value)}$`, "i") },
    },
    { projection: { _id: 1 } },
  );

  return methodDoc?._id
    ? (methodDoc._id as { toString: () => string }).toString()
    : null;
}

export async function resolveStoredDocumentPayment(options: {
  userId: string;
  body: any;
  amountKeys?: string[];
  methodKeys?: string[];
  requireAmount?: boolean;
}): Promise<
  | { ok: true; payment: StoredDocumentPayment; splits: PaymentSplit[] }
  | { ok: false; error: string }
> {
  const amountKeys = options.amountKeys || [
    "paidAmount",
    "paid_amount",
    "paymentAmount",
    "payment_amount",
    "receivedAmount",
    "received_amount",
  ];
  const methodKeys = options.methodKeys || [
    "paymentMethodId",
    "payment_method_id",
    "method",
  ];

  let amount = 0;
  for (const key of amountKeys) {
    if (options.body?.[key] != null && options.body[key] !== "") {
      amount = Number(options.body[key]) || 0;
      break;
    }
  }

  let method = "";
  for (const key of methodKeys) {
    if (options.body?.[key]) {
      method = String(options.body[key]);
      break;
    }
  }

  const incoming = getPaymentSplits({
    ...options.body,
    paid_amount: amount,
    payment_amount: amount,
    received_amount: amount,
    payment_method_id: method,
    splits: options.body?.splits,
  });

  const resolvedSplits: PaymentSplit[] = [];
  for (const split of incoming) {
    const resolved = await resolvePaymentMethodId(options.userId, split.method);
    if (!resolved) {
      return { ok: false, error: "Valid payment method is required" };
    }
    if (split.amount > 0) {
      resolvedSplits.push({ method: resolved, amount: split.amount });
    }
  }

  const fallbackMethod =
    (await resolvePaymentMethodId(options.userId, method)) ||
    resolvedSplits[0]?.method ||
    "";

  if (resolvedSplits.length === 0 && options.requireAmount !== false && amount > 0) {
    return { ok: false, error: "Valid payment method is required" };
  }

  if (
    resolvedSplits.length === 0 &&
    options.requireAmount === false &&
    !fallbackMethod
  ) {
    return { ok: false, error: "Valid payment method is required" };
  }

  const payment = buildStoredDocumentPayment({
    splits: resolvedSplits,
    method: fallbackMethod,
    amount,
  });

  return { ok: true, payment, splits: resolvedSplits };
}

export async function assertOutgoingSplitBalances(options: {
  userId: string;
  splits: PaymentSplit[];
  excludeSource?: any;
}): Promise<
  | { ok: true }
  | {
      ok: false;
      message: string;
      availableBalance: number;
      requiredAmount: number;
    }
> {
  for (const split of options.splits) {
    const serverBalance = await getServerPaymentMethodBalance({
      userId: options.userId,
      paymentMethodId: split.method,
      excludeSource: options.excludeSource,
      excludeEffect: "add",
    });

    if (split.amount > serverBalance) {
      return {
        ok: false,
        message: `Insufficient balance in selected payment method. Available: Rs. ${serverBalance.toFixed(2)}, Required: Rs. ${split.amount.toFixed(2)}`,
        availableBalance: serverBalance,
        requiredAmount: split.amount,
      };
    }
  }

  return { ok: true };
}

export async function insertSplitCashTransactions(options: {
  userId: string;
  orderId: any;
  splits: PaymentSplit[];
  amountFallback: number;
  methodFallback: string;
  category: string;
  type: "income" | "expense";
  description: string;
  paymentDate: Date;
}) {
  const transactionsCollection = await getCollection(COLLECTIONS.TRANSACTIONS);
  const splits =
    options.splits.length > 0
      ? options.splits
      : options.amountFallback > 0
        ? [{ method: options.methodFallback || "cash", amount: options.amountFallback }]
        : [];

  if (splits.length === 0) return;

  await transactionsCollection.insertMany(
    splits.map((split) => ({
      user_id: toObjectId(options.userId),
      amount: split.amount,
      status: "completed",
      category: options.category,
      type: options.type,
      description: options.description,
      payment_date: options.paymentDate,
      payment_method_id: toStoredMethodId(split.method),
      order_id: options.orderId,
      created_at: new Date(),
    })),
  );
}
