export interface PaymentSplit {
  method: string;
  amount: number;
}

export interface StoredOrderPayment {
  method: string;
  paid_amount: number;
  paid_date: string | Date | null;
  no_payment_at_all: boolean;
  splits?: PaymentSplit[];
}

function normalizeMethod(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object" && value !== null && "toString" in value) {
    return String((value as { toString: () => string }).toString()).trim();
  }
  return String(value).trim();
}

function readPayment(source: any) {
  if (!source) return null;
  if (source.payment && typeof source.payment === "object") return source.payment;
  return source;
}

export function getPaymentSplits(source: any): PaymentSplit[] {
  if (!source) return [];

  const payment = readPayment(source);
  const noPayment = Boolean(
    payment?.no_payment_at_all ??
      payment?.noPaymentAtAll ??
      source?.no_payment_at_all ??
      source?.noPaymentAtAll,
  );
  if (noPayment) return [];

  const rawSplits = payment?.splits ?? source?.splits;
  if (Array.isArray(rawSplits) && rawSplits.length > 0) {
    return rawSplits
      .map((split: any) => ({
        method:
          normalizeMethod(
            split?.method ?? split?.method_id ?? split?.payment_method_id,
          ) || "cash",
        amount: Number(split?.amount ?? split?.paid_amount ?? 0) || 0,
      }))
      .filter((split: PaymentSplit) => split.amount > 0);
  }

  const paid =
    Number(
      payment?.paid_amount ??
        payment?.paidAmount ??
        payment?.payment_amount ??
        payment?.paymentAmount ??
        payment?.received_amount ??
        payment?.receivedAmount ??
        source?.paid_amount ??
        source?.paidAmount ??
        source?.payment_amount ??
        source?.paymentAmount ??
        source?.received_amount ??
        source?.receivedAmount ??
        0,
    ) || 0;
  if (paid <= 0) return [];

  const method =
    normalizeMethod(
      payment?.method ??
        source?.payment_method_id ??
        source?.paymentMethodId ??
        payment?.payment_method_id ??
        payment?.paymentMethodId,
    ) || "cash";

  return [{ method, amount: paid }];
}

export function getPaidAmountFromPayment(source: any): number {
  const splits = getPaymentSplits(source);
  if (splits.length > 0) {
    return splits.reduce((sum, split) => sum + split.amount, 0);
  }

  const payment = readPayment(source);
  if (payment?.no_payment_at_all || payment?.noPaymentAtAll) return 0;
  return (
    Number(
      payment?.paid_amount ??
        payment?.paidAmount ??
        payment?.payment_amount ??
        payment?.paymentAmount ??
        payment?.received_amount ??
        payment?.receivedAmount ??
        source?.paid_amount ??
        source?.paidAmount ??
        source?.payment_amount ??
        source?.paymentAmount ??
        source?.received_amount ??
        source?.receivedAmount ??
        0,
    ) || 0
  );
}

export function getAmountPaidByMethod(
  source: any,
  matchesMethod: (method: string | null | undefined) => boolean,
): number {
  const splits = getPaymentSplits(source);
  if (splits.length === 0) return 0;
  return splits.reduce(
    (sum, split) => (matchesMethod(split.method) ? sum + split.amount : sum),
    0,
  );
}

export function mergePaymentSplits(splits: PaymentSplit[]): PaymentSplit[] {
  const merged = new Map<string, number>();
  for (const split of splits) {
    const method = normalizeMethod(split.method);
    const amount = Number(split.amount) || 0;
    if (!method || amount <= 0) continue;
    merged.set(method, (merged.get(method) || 0) + amount);
  }
  return Array.from(merged.entries()).map(([method, amount]) => ({
    method,
    amount,
  }));
}

export function buildStoredOrderPayment(options: {
  splits?: PaymentSplit[];
  method?: string | null;
  paidAmount?: number;
  paidDate?: string | Date | null;
  noPaymentAtAll?: boolean;
}): StoredOrderPayment | null {
  const merged = mergePaymentSplits(
    options.splits && options.splits.length > 0
      ? options.splits
      : options.paidAmount && options.paidAmount > 0
        ? [
            {
              method: normalizeMethod(options.method) || "cash",
              amount: Number(options.paidAmount) || 0,
            },
          ]
        : [],
  );

  const paidAmount = merged.reduce((sum, split) => sum + split.amount, 0);
  if (options.noPaymentAtAll || paidAmount <= 0) {
    return {
      method: normalizeMethod(options.method) || merged[0]?.method || "",
      paid_amount: 0,
      paid_date: null,
      no_payment_at_all: true,
    };
  }

  const stored: StoredOrderPayment = {
    method: merged[0]?.method || normalizeMethod(options.method) || "cash",
    paid_amount: paidAmount,
    paid_date: options.paidDate ?? null,
    no_payment_at_all: false,
  };

  if (merged.length > 1) {
    stored.splits = merged;
  }

  return stored;
}

export function resolvePaymentMethodName(
  method: string,
  methodMap: Map<string, string>,
): string {
  const methodStr = normalizeMethod(method);
  if (!methodStr) return "Cash";
  if (methodMap.has(methodStr)) return methodMap.get(methodStr)!;
  const lower = methodStr.toLowerCase();
  if (lower === "cash") return "Cash";
  if (lower === "cheque") return "Cheque";
  return methodStr;
}

export function formatPaymentMethodNames(
  source: any,
  methodMap: Map<string, string>,
  emptyLabel = "-",
): string {
  const splits = getPaymentSplits(source);
  if (splits.length === 0) {
    const paid = getPaidAmountFromPayment(source);
    return paid > 0 ? "Direct" : emptyLabel;
  }

  const names = splits.map((split) =>
    resolvePaymentMethodName(split.method, methodMap),
  );
  return Array.from(new Set(names)).join(" + ");
}

export interface StoredDocumentPayment {
  method: string;
  amount: number;
  splits?: PaymentSplit[];
}

export function paymentLinesToSplits(
  lines: Array<{ method?: string; amount?: number | "" }>,
): PaymentSplit[] {
  return mergePaymentSplits(
    lines.map((line) => ({
      method: normalizeMethod(line.method),
      amount: line.amount === "" ? 0 : Number(line.amount) || 0,
    })),
  );
}

export function paymentLinesFromDocument(source: any): Array<{
  method: string;
  amount: number | "";
}> {
  const splits = getPaymentSplits(source);
  if (splits.length > 0) {
    return splits.map((split) => ({
      method: split.method,
      amount: split.amount,
    }));
  }

  const method = normalizeMethod(
    source?.payment?.method ??
      source?.payment_method_id ??
      source?.paymentMethodId,
  );
  return [{ method, amount: "" }];
}

export function documentUsesPaymentMethod(
  source: any,
  methodId: string,
): boolean {
  if (!methodId || methodId === "all") return true;
  const target = normalizeMethod(methodId);
  if (!target) return true;

  const splits = getPaymentSplits(source);
  if (splits.some((split) => split.method === target)) return true;

  const stored = normalizeMethod(
    source?.payment?.method ??
      source?.payment_method_id ??
      source?.paymentMethodId,
  );
  return stored === target;
}

export function buildStoredDocumentPayment(options: {
  splits?: PaymentSplit[];
  method?: string | null;
  amount?: number;
}): StoredDocumentPayment {
  const merged = mergePaymentSplits(
    options.splits && options.splits.length > 0
      ? options.splits
      : options.amount && options.amount > 0
        ? [
            {
              method: normalizeMethod(options.method) || "cash",
              amount: Number(options.amount) || 0,
            },
          ]
        : [],
  );

  const amount = merged.reduce((sum, split) => sum + split.amount, 0);
  const stored: StoredDocumentPayment = {
    method: merged[0]?.method || normalizeMethod(options.method) || "",
    amount,
  };

  if (merged.length > 1) {
    stored.splits = merged;
  }

  return stored;
}

export function stringifyPaymentSplits(splits: unknown) {
  if (!Array.isArray(splits)) return splits;
  return splits.map((split: any) => ({
    ...split,
    method:
      split?.method && typeof split.method === "object"
        ? split.method.toString()
        : split?.method,
    method_id:
      split?.method_id && typeof split.method_id === "object"
        ? split.method_id.toString()
        : split?.method_id,
  }));
}

export function toClientPaymentPayload(payment: StoredOrderPayment | null) {
  if (!payment || payment.no_payment_at_all || payment.paid_amount <= 0) {
    return {
      method: payment?.method || "",
      paidAmount: 0,
      paidDate: null,
      noPaymentAtAll: true,
    };
  }

  return {
    method: payment.method,
    paidAmount: payment.paid_amount,
    paidDate: payment.paid_date,
    noPaymentAtAll: false,
    ...(payment.splits && payment.splits.length > 1
      ? { splits: payment.splits }
      : {}),
  };
}
