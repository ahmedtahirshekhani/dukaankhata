import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { requirePermission } from "@/lib/auth/rbac";
import {
  getCollection,
  COLLECTIONS,
  toObjectId,
  isValidObjectId,
  updateUserLastActivity,
} from "@/lib/db/mongodb";
import { ObjectId } from "mongodb";
import { parsePKTDateBoundary, toHTMLDateString } from "@/lib/date-utils";
import { getAmountPaidByMethod } from "@/lib/payment-methods/payment-splits";

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDateRange(fromDate: string, toDate: string) {
  const from = parsePKTDateBoundary(fromDate, false);
  const to = parsePKTDateBoundary(toDate, true);

  if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error("Invalid date range");
  }

  if (from.getTime() > to.getTime()) {
    throw new Error("fromDate cannot be greater than toDate");
  }

  return { from, to };
}

export async function GET(request: NextRequest) {
  try {
    const user = (await getCurrentUser()) as { id: string } | null;
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const authCheck = await requirePermission("payment_methods.view");
    if (!authCheck.allowed) return authCheck.response!;

    const { searchParams } = new URL(request.url);
    const bankAccountId = searchParams.get("bankAccountId");
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    if (!bankAccountId) {
      return NextResponse.json({ error: "bankAccountId is required" }, { status: 400 });
    }
    if (!fromDate || !toDate) {
      return NextResponse.json({ error: "fromDate and toDate are required" }, { status: 400 });
    }

    const userId = toObjectId(user.id);
    const { from, to } = parseDateRange(fromDate, toDate);

    const paymentMethodCollection = await getCollection(COLLECTIONS.PAYMENT_METHODS);

    let bankAccount: any = null;
    if (isValidObjectId(bankAccountId)) {
      bankAccount = await paymentMethodCollection.findOne({
        _id: toObjectId(bankAccountId),
        user_id: userId,
      });
    }

    if (!bankAccount) {
      bankAccount = await paymentMethodCollection.findOne({
        user_id: userId,
        $or: [
          { id: bankAccountId },
          ...(isValidObjectId(bankAccountId) ? [{ _id: toObjectId(bankAccountId) }] : []),
          { local_id: bankAccountId },
          { bank_name: { $regex: new RegExp(`^${escapeRegex(bankAccountId)}$`, "i") } },
          ...(bankAccountId.toLowerCase() === "cash" ? [{ is_default: true }] : [])
        ]
      } as any);
    }

    if (!bankAccount && (bankAccountId.toLowerCase() === "cash" || bankAccountId.toLowerCase().includes("cash"))) {
      bankAccount = await paymentMethodCollection.findOne({
        user_id: userId,
        $or: [{ is_default: true }, { bank_name: { $regex: /cash/i } }]
      });
    }

    if (!bankAccount) {
      // Fallback synthetic representation if bank account is not found in DB
      bankAccount = {
        _id: isValidObjectId(bankAccountId) ? toObjectId(bankAccountId) : bankAccountId,
        bank_name: bankAccountId.toLowerCase() === "cash" ? "Cash in Hand" : bankAccountId,
        opening_balance: 0,
        is_default: bankAccountId.toLowerCase() === "cash"
      };
    }

    const openingBalance = bankAccount.opening_balance || 0;

    const isCashAccount = Boolean(
      bankAccount.is_default ||
      bankAccount.bank_name?.toLowerCase().includes("cash") ||
      bankAccountId.toLowerCase() === "cash"
    );
    const isChequeAccount = Boolean(bankAccount.bank_name?.toLowerCase().includes("cheque"));

    const pmValues: any[] = [];
    if (bankAccount._id) {
      pmValues.push(bankAccount._id);
      pmValues.push(bankAccount._id.toString());
    }
    if (bankAccount.id) pmValues.push(bankAccount.id);
    if (bankAccount.local_id) pmValues.push(bankAccount.local_id);
    if (bankAccountId) {
      pmValues.push(bankAccountId);
      if (isValidObjectId(bankAccountId)) {
        pmValues.push(toObjectId(bankAccountId));
      }
    }
    if (bankAccount.bank_name) {
      pmValues.push(bankAccount.bank_name);
    }
    if (bankAccount.name) {
      pmValues.push(bankAccount.name);
    }
    if (isCashAccount) {
      pmValues.push("cash", "Cash", "CASH", null, "");
    }
    if (isChequeAccount) {
      pmValues.push("cheque", "Cheque", "CHEQUE");
    }

    const pmStringQuery = { $in: pmValues };

    const parseToISO = (dateVal: any, fallback: any = new Date()) => {
      if (!dateVal) {
        return fallback instanceof Date ? fallback.toISOString() : (fallback ? new Date(fallback).toISOString() : new Date().toISOString());
      }
      const d = new Date(dateVal);
      if (Number.isNaN(d.getTime())) {
        return fallback instanceof Date ? fallback.toISOString() : (fallback ? new Date(fallback).toISOString() : new Date().toISOString());
      }
      return d.toISOString();
    };

    const orderQuery: any = {
      user_id: userId,
      $or: [
        { 'payment.method': pmStringQuery },
        { payment_method_id: pmStringQuery },
        { 'payment.splits.method': pmStringQuery },
        { 'payment.splits.method_id': pmStringQuery },
        ...(isCashAccount ? [
          { 'payment.method': { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { 'payment.method': { $exists: false } },
          { payment_method_id: { $exists: false } },
          { 'payment.splits.method': { $in: ['cash', 'Cash', 'CASH'] } },
        ] : [])
      ]
    };

    const splitMethodQuery = [
      { payment_method_id: pmStringQuery },
      { "splits.method": pmStringQuery },
      { "splits.method_id": pmStringQuery },
    ];

    const ctQuery: any = {
      user_id: userId,
      $or: [
        ...splitMethodQuery,
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const pbQuery: any = {
      user_id: userId,
      $or: [
        ...splitMethodQuery,
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const srQuery: any = {
      user_id: userId,
      $or: [
        ...splitMethodQuery,
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const expQuery: any = {
      user_id: userId,
      source_type: { $ne: "stock_adjustment" },
      category: { $ne: "Stock Adjustment" },
      $or: [
        { payment_method_id: pmStringQuery },
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const vtQuery: any = {
      user_id: userId,
      $or: [
        { payment_method_id: pmStringQuery },
        { paymentMethodId: pmStringQuery },
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const caQuery: any = {
      user_id: userId,
      is_deleted: { $ne: true },
      is_delete: { $nin: [1, true, "1"] },
      $or: [
        { payment_method_id: pmStringQuery },
        ...(bankAccount.bank_name ? [{ account_name: { $regex: new RegExp(`^${escapeRegex(bankAccount.bank_name)}$`, 'i') } }] : []),
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } },
          { account_name: { $regex: /cash/i } }
        ] : [])
      ]
    };

    const prQuery: any = {
      user_id: userId,
      is_deleted: { $ne: true },
      is_delete: { $nin: [1, true, "1"] },
      $or: [
        ...splitMethodQuery,
        ...(isCashAccount ? [
          { payment_method_id: { $in: ['cash', 'Cash', 'CASH', null, ''] } },
          { payment_method_id: { $exists: false } }
        ] : [])
      ]
    };

    const [
      customerTransactions,
      vendorTransactions,
      orders,
      purchaseBills,
      saleReturns,
      purchaseReturns,
      expenses,
      cashAdjustments
    ] = await Promise.all([
      getCollection(COLLECTIONS.CUSTOMER_TRANSACTIONS).then(c => c.find(ctQuery).toArray()),
      getCollection(COLLECTIONS.VENDOR_TRANSACTIONS).then(c => c.find(vtQuery).toArray()).catch(() => []),
      getCollection(COLLECTIONS.ORDERS).then(c => c.find(orderQuery).toArray()),
      getCollection(COLLECTIONS.PURCHASE_BILLS).then(c => c.find(pbQuery).toArray()),
      getCollection(COLLECTIONS.SALE_RETURN_TRANSACTIONS).then(c => c.find(srQuery).toArray()),
      getCollection(COLLECTIONS.PURCHASE_RETURN_TRANSACTIONS).then(c => c.find(prQuery).toArray()),
      getCollection(COLLECTIONS.EXPENSES).then(c => c.find(expQuery).toArray()),
      getCollection(COLLECTIONS.CASH_ADJUSTMENTS).then(c => c.find(caQuery).toArray())
    ]);

    let transactions: any[] = [];

    // Vendor Transactions -> OUT (for payment-out) / IN (for refund/payment-in)
    (vendorTransactions || []).forEach(t => {
      const amount = Number(t.payment_amount || t.amount || 0);
      if (amount > 0) {
        const isPaymentOut = t.type === 'payment-out' || !t.type;
        const voucherNo = t.payment_number || t.paymentNumber || t.voucher_no || t.reference_no || null;
        const txnDate = t.date || t.payment_date || t.created_at;
        transactions.push({
          id: t._id.toString(),
          type: isPaymentOut ? 'Payment Out' : 'Payment In',
          rawType: isPaymentOut ? 'payment_out' : 'payment_in',
          voucherNo: voucherNo,
          description: t.description || (isPaymentOut ? 'Payment to vendor' : 'Payment from vendor'),
          amount: amount,
          direction: isPaymentOut ? 'OUT' : 'IN',
          dateTime: parseToISO(txnDate, t.created_at),
          createdAt: new Date(t.created_at || txnDate || Date.now()).getTime()
        });
      }
    });

    // Payment In (type: payment-in) -> IN
    // Payment Out (type: payment-out) -> OUT
    const matchesStatementMethod = (method?: string | null) => {
      const str = (method || "").toString();
      if (!str) return isCashAccount;
      if (pmValues.some((v) => v != null && v.toString() === str)) return true;
      if (isCashAccount && (str.toLowerCase() === "cash" || str === "")) return true;
      if (isChequeAccount && str.toLowerCase() === "cheque") return true;
      return false;
    };

    customerTransactions.forEach(t => {
      const amount = getAmountPaidByMethod(t, matchesStatementMethod);
      if (amount > 0) {
        const isPaymentOut = t.type === 'payment-out';
        const voucherNo = t.payment_number || t.paymentNumber || t.voucher_no || t.reference_no || t.invoice_no || null;
        const txnDate = t.date || t.payment_date || t.created_at;
        let desc = t.description;
        if (!desc || desc === 'Payment sent to vendor' || desc === 'Payment received from customer') {
          desc = isPaymentOut ? 'Payment sent to party' : 'Payment received from party';
        }
        transactions.push({
          id: t._id.toString(),
          type: isPaymentOut ? 'Payment Out' : (t.type === 'payment-in' ? 'Payment In' : 'Payment'),
          rawType: isPaymentOut ? 'payment_out' : (t.type === 'payment-in' ? 'payment_in' : 'payment'),
          voucherNo: voucherNo,
          description: desc,
          amount: amount,
          direction: isPaymentOut ? 'OUT' : 'IN',
          dateTime: parseToISO(txnDate, t.created_at),
          createdAt: new Date(t.created_at || txnDate || Date.now()).getTime()
        });
      }
    });

    // Cash Invoices -> IN (if paid via this method)
    orders.forEach(o => {
      const paidAmount = getAmountPaidByMethod(o, matchesStatementMethod);
      if (paidAmount > 0) {
        const voucherNo = o.invoice_no || o.order_number || null;
        const orderDate = o.sale_date || o.order_date || o.date || o.payment?.paid_date || o.created_at;
        transactions.push({
          id: o._id.toString(),
          type: 'Sale Invoice',
          rawType: 'order',
          voucherNo: voucherNo,
          description: 'Sale Invoice',
          amount: paidAmount,
          direction: 'IN',
          dateTime: parseToISO(orderDate, o.created_at),
          createdAt: new Date(o.created_at || orderDate || Date.now()).getTime()
        });
      }
    });

    // Purchase Bills -> OUT
    purchaseBills.forEach(p => {
      const paidAmount = getAmountPaidByMethod(p, matchesStatementMethod);
      if (paidAmount > 0) {
        const voucherNo = p.bill_no || p.purchase_number || p.purchase_no || null;
        const pbDate = p.payment?.paid_date || p.purchase_date || p.bill_date || p.date || p.created_at;
        transactions.push({
          id: p._id.toString(),
          type: 'Purchase Bill',
          rawType: 'purchase_bill',
          voucherNo: voucherNo,
          description: 'Purchase Bill',
          amount: paidAmount,
          direction: 'OUT',
          dateTime: parseToISO(pbDate, p.created_at),
          createdAt: new Date(p.created_at || pbDate || Date.now()).getTime()
        });
      }
    });

    // Sale Returns -> OUT
    saleReturns.forEach(s => {
      const paidAmount = getAmountPaidByMethod(s, matchesStatementMethod);
      if (paidAmount > 0) {
        const voucherNo = s.return_number || null;
        const srDate = s.date || s.return_date || s.created_at;
        transactions.push({
          id: s._id.toString(),
          type: 'Sale Return',
          rawType: 'sale_return',
          voucherNo: voucherNo,
          description: 'Sale Return Refund',
          amount: paidAmount,
          direction: 'OUT',
          dateTime: parseToISO(srDate, s.created_at),
          createdAt: new Date(s.created_at || srDate || Date.now()).getTime()
        });
      }
    });

    // Purchase Returns -> IN (refund received from vendor)
    purchaseReturns.forEach(pr => {
      const receivedAmount = getAmountPaidByMethod(pr, matchesStatementMethod);
      if (receivedAmount > 0) {
        const voucherNo = pr.return_number || null;
        const prDate = pr.date || pr.return_date || pr.created_at;
        transactions.push({
          id: pr._id.toString(),
          type: 'Purchase Return',
          rawType: 'purchase_return',
          voucherNo: voucherNo,
          description: pr.party_name ? `Purchase Return Refund (${pr.party_name})` : 'Purchase Return Refund',
          amount: receivedAmount,
          direction: 'IN',
          dateTime: parseToISO(prDate, pr.created_at),
          createdAt: new Date(pr.created_at || prDate || Date.now()).getTime()
        });
      }
    });

    // Expenses -> OUT
    expenses.forEach(e => {
      const amount = Number(e.amount || 0);
      if (amount > 0) {
        const voucherNo = e.expense_number || e.expense_no || e.receipt_no || null;
        const expDate = e.date || e.expense_date || e.created_at;
        transactions.push({
          id: e._id.toString(),
          type: 'Expense',
          rawType: 'expense',
          voucherNo: voucherNo,
          description: e.category || e.description || 'Expense',
          amount: amount,
          direction: 'OUT',
          dateTime: parseToISO(expDate, e.created_at),
          createdAt: new Date(e.created_at || expDate || Date.now()).getTime()
        });
      }
    });

    // Cash Adjustments -> IN (for Add) / OUT (for Reduce)
    cashAdjustments.forEach(ca => {
      const amount = Number(ca.amount || 0);
      if (amount > 0) {
        const isReduce = ca.type === 'reduce';
        const voucherNo = ca.ref_no || null;
        const caDate = ca.date || ca.created_at;
        const desc = ca.reason ? `Cash Adjustment: ${ca.reason}` : (isReduce ? 'Cash Adjustment (Reduce)' : 'Cash Adjustment (Add)');
        transactions.push({
          id: ca._id.toString(),
          type: isReduce ? 'Cash Adjustment (-)' : 'Cash Adjustment (+)',
          rawType: 'cash_adjustment',
          voucherNo: voucherNo,
          description: desc,
          amount: amount,
          direction: isReduce ? 'OUT' : 'IN',
          dateTime: parseToISO(caDate, ca.created_at),
          createdAt: new Date(ca.created_at || caDate || Date.now()).getTime()
        });
      }
    });

    // Sort all transactions chronologically (PKT calendar day -> createdAt -> dateTime)
    const sortByChronological = (a: any, b: any) => {
      const dayA = toHTMLDateString(a.dateTime) || "";
      const dayB = toHTMLDateString(b.dateTime) || "";
      if (dayA !== dayB) return dayA.localeCompare(dayB);
      const cDiff = (a.createdAt || 0) - (b.createdAt || 0);
      if (cDiff !== 0) return cDiff;
      return new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime();
    };
    transactions.sort(sortByChronological);

    // Calculate balances and filter by date range
    let currentBalance = openingBalance;
    let filteredTransactions: any[] = [];
    let periodOpeningBalance = openingBalance;
    
    let totalIn = 0;
    let totalOut = 0;

    for (const t of transactions) {
      const tDate = new Date(t.dateTime);
      
      const isBeforeFrom = tDate < from;
      const isInRange = tDate >= from && tDate <= to;

      if (t.direction === 'IN') {
        currentBalance += t.amount;
        if (isBeforeFrom) {
          periodOpeningBalance += t.amount;
        } else if (isInRange) {
          totalIn += t.amount;
        }
      } else {
        currentBalance -= t.amount;
        if (isBeforeFrom) {
          periodOpeningBalance -= t.amount;
        } else if (isInRange) {
          totalOut += t.amount;
        }
      }

      if (isInRange) {
        filteredTransactions.push({
          ...t,
          balance: currentBalance,
          debit: t.direction === 'IN' ? t.amount : 0,
          credit: t.direction === 'OUT' ? t.amount : 0
        });
      }
    }

    // Sort filtered transactions chronologically (oldest entries on top)
    filteredTransactions.sort(sortByChronological);

    // Virtual Opening Balance record
    const openingDate = from.getFullYear() <= 1970 && bankAccount.created_at
      ? new Date(bankAccount.created_at).toISOString()
      : from.toISOString();

    const openingBalanceRecord = {
      id: "opening_balance",
      type: "Opening Balance",
      rawType: "opening_balance",
      voucherNo: "-",
      description: "Opening Balance",
      amount: Math.abs(periodOpeningBalance),
      direction: periodOpeningBalance >= 0 ? "IN" : "OUT",
      debit: periodOpeningBalance > 0 ? periodOpeningBalance : 0,
      credit: periodOpeningBalance < 0 ? Math.abs(periodOpeningBalance) : 0,
      balance: periodOpeningBalance,
      dateTime: openingDate,
    };

    const summary = {
      openingBalance: periodOpeningBalance,
      totalIn,
      totalOut,
      currentBalance: currentBalance
    };

    await updateUserLastActivity();
    return NextResponse.json({
      transactions: [openingBalanceRecord, ...filteredTransactions],
      summary,
    });
  } catch (err: unknown) {
    console.error("bank-accounts statement GET error", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
