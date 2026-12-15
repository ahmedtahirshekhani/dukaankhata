import { useState, useEffect } from "react";
import { liveQuery } from "dexie";
import { db } from "../db/offline-db";
import { safeDate, toHTMLDateString, parseSafeDate } from "@/lib/date-utils";

// Custom hook to replace useLiveQuery from dexie-react-hooks
// This fixes the Next.js App Router bug where navigating back returns an empty/stale state
function useSafeLiveQuery<T>(
  querier: () => Promise<T> | T,
  deps: any[] = [],
): T | undefined {
  const [data, setData] = useState<T | undefined>(undefined);

  useEffect(() => {
    // Standard Dexie liveQuery subscription
    const observable = liveQuery(querier);
    const subscription = observable.subscribe({
      next: (val) => setData(val),
      error: (err) => console.error("useSafeLiveQuery error:", err),
    });

    // Manual fetch fallback on window focus to ensure data is immediately retrieved
    const handleFocus = async () => {
      try {
        const result = await querier();
        setData(result);
      } catch (err) {
        console.error("useSafeLiveQuery focus fetch error:", err);
      }
    };
    
    // Also listen for initialSyncComplete from SyncEngine
    const handleSync = async () => {
      try {
        const result = await querier();
        setData(result);
      } catch (err) {}
    };

    window.addEventListener("focus", handleFocus);
    window.addEventListener("initialSyncComplete", handleSync);
    window.addEventListener("syncComplete", handleSync);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("initialSyncComplete", handleSync);
      window.removeEventListener("syncComplete", handleSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return data;
}

export function useOfflineCustomers(searchQuery: string = "") {
  return useSafeLiveQuery(() => {
    return db.parties
      .filter((party) => {
        // Filter out deleted parties
        if (party.is_delete === 1) return false;

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          return Boolean(
            party.name?.toLowerCase().includes(lowerSearch) ||
            party.phone?.includes(searchQuery) ||
            party.company_name?.toLowerCase().includes(lowerSearch),
          );
        }
        return true;
      })
      .toArray()
      .then((arr) =>
        arr.sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        }),
      );
  }, [searchQuery]);
}

export function useOfflineProducts(
  searchQuery: string = "",
  type: string = "all",
) {
  return useSafeLiveQuery(() => {
    let collection = db.products;

    return collection
      .filter((product) => {
        let matchesSearch = true;
        let matchesType = true;

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          matchesSearch =
            product.name?.toLowerCase().includes(lowerSearch) ||
            product.sku?.toLowerCase().includes(lowerSearch) ||
            product.category?.toLowerCase().includes(lowerSearch);
        }

        if (type && type !== "all") {
          matchesType = product.type === type;
        }

        return matchesSearch && matchesType && product.is_delete !== 1;
      })
      .toArray()
      .then((arr) =>
        arr.sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        }),
      );
  }, [searchQuery, type]);
}

export function useOfflineCategories(searchQuery: string = "") {
  return useSafeLiveQuery(() => {
    return db.categories
      .filter((category) => {
        if (category.is_delete === 1) return false;
        if (searchQuery) {
          return Boolean(
            (category.category_name || category.name)
              ?.toLowerCase()
              .includes(searchQuery.toLowerCase()),
          );
        }
        return true;
      })
      .toArray()
      .then((arr) =>
        arr.sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        }),
      );
  }, [searchQuery]);
}

export function useOfflineBranches(searchQuery: string = "") {
  return useSafeLiveQuery(() => {
    return db.branches
      .filter((branch) => {
        if (searchQuery) {
          return Boolean(
            branch.name?.toLowerCase().includes(searchQuery.toLowerCase()),
          );
        }
        return true;
      })
      .toArray()
      .then((arr) =>
        arr.sort((a, b) => a.name.localeCompare(b.name)),
      );
  }, [searchQuery]);
}

export function useOfflineOrders(
  searchQuery: string = "",
  statusFilter: string = "all",
) {
  return useSafeLiveQuery(async () => {
    const [allOrders, allParties] = await Promise.all([
      db.orders.orderBy("created_at").reverse().toArray(),
      db.parties.toArray(),
    ]);

    const partyMap = new Map(
      allParties.map((p) => [(p.id || p._id)?.toString(), p]),
    );

    const withCustomers = allOrders.map((o) => {
      const customer = o.customer_id ? partyMap.get(o.customer_id.toString()) : null;
      return {
        ...o,
        customer: customer
          ? {
              id: customer.id || customer._id,
              name: customer.name,
              email: customer.email,
              phone: customer.phone,
              company_name: customer.company_name,
              company_address: customer.company_address,
            }
          : (o.customer || null),
      };
    });

    let filtered = withCustomers.filter(
      (o) => o.is_delete !== 1 && !o.is_deleted && o.status !== "cancelled" && o.status !== "deleted"
    );
    if (statusFilter !== "all") {
      filtered = filtered.filter((o) => o.status === statusFilter);
    }

    if (searchQuery) {
      const term = searchQuery.toLowerCase().trim();
      filtered = filtered.filter((o) => {
        const invoiceNoMatch = o.invoice_no?.toLowerCase().includes(term);
        const idMatch = o.id?.toString().toLowerCase().includes(term);
        const customerNameMatch = o.customer?.name?.toLowerCase().includes(term);
        const customerPhoneMatch = o.customer?.phone?.toLowerCase().includes(term);
        const companyNameMatch = o.customer?.company_name?.toLowerCase().includes(term);
        return Boolean(
          invoiceNoMatch ||
          idMatch ||
          customerNameMatch ||
          customerPhoneMatch ||
          companyNameMatch
        );
      });
    }

    filtered.sort((a, b) => {
      const getOrderDayTime = (order: any) => {
        const raw = order.sale_date || order.order_date || order.date || order.created_at;
        if (!raw) return 0;
        const htmlDay = toHTMLDateString(raw);
        return htmlDay ? parseSafeDate(htmlDay).getTime() : 0;
      };
      const dateA = getOrderDayTime(a);
      const dateB = getOrderDayTime(b);
      if (dateB !== dateA) return dateB - dateA;
      const createA = a.created_at ? new Date(a.created_at).getTime() : (a.updated_at ? new Date(a.updated_at).getTime() : 0);
      const createB = b.created_at ? new Date(b.created_at).getTime() : (b.updated_at ? new Date(b.updated_at).getTime() : 0);
      if (createB !== createA) return createB - createA;
      return (b.invoice_no || b.id || "").toString().localeCompare((a.invoice_no || a.id || "").toString());
    });

    return filtered;
  }, [searchQuery, statusFilter]);
}

export function useOfflineExpenses(searchQuery: string = "") {
  return useSafeLiveQuery(async () => {
    const [expenses, allMethods] = await Promise.all([
      db.expenses.toArray(),
      db.payment_methods.toArray(),
    ]);

    const methodMap = new Map<string, string>(
      allMethods.map((m) => [
        (m.id || m._id)?.toString(),
        m.name || m.bankName || m.bank_name || "",
      ]),
    );

    const defaultCashMethod = allMethods.find(
      (m) =>
        m.is_default ||
        String(m.bank_name || m.name || "").toLowerCase().includes("cash"),
    );
    const defaultCashName =
      defaultCashMethod?.bank_name || defaultCashMethod?.name || "Cash in Hand";

    return expenses
      .map((e) => {
        const formattedDate = e.date ? toHTMLDateString(e.date) : "";
        const isStockAdj =
          e.source_type === "stock_adjustment" ||
          e.sourceType === "stock_adjustment" ||
          String(e.category || "").trim().toLowerCase() === "stock adjustment" ||
          String(e.id || "").startsWith("exp_adj_");

        const rawPmId = (e.paymentMethodId || e.payment_method_id)?.toString() || "";
        const paymentMethodId = isStockAdj ? "" : rawPmId || "cash";
        let paymentMethodName = "";
        if (!isStockAdj) {
          paymentMethodName =
            e.paymentMethodName ||
            e.payment_method_name ||
            methodMap.get(paymentMethodId) ||
            (paymentMethodId.toLowerCase() === "cash"
              ? defaultCashName
              : paymentMethodId.toLowerCase() === "cheque"
                ? "Cheque"
                : defaultCashName);
        }

        return {
          ...e,
          expenseNumber: e.expenseNumber || e.expense_number || "-",
          itemName: e.itemName || e.item_name || "-",
          raw_date: e.date,
          date: formattedDate,
          created_at: e.created_at || e.createdAt,
          updated_at: e.updated_at || e.updatedAt,
          paymentMethodId,
          paymentMethodName,
          sourceType: e.source_type || e.sourceType || (isStockAdj ? "stock_adjustment" : undefined),
          isStockAdjustment: isStockAdj,
        };
      })
      .filter((e) => {
        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          return Boolean(
            e.expenseNumber?.toLowerCase().includes(lowerSearch) ||
            e.category?.toLowerCase().includes(lowerSearch) ||
            e.itemName?.toLowerCase().includes(lowerSearch) ||
            e.paymentMethodName?.toLowerCase().includes(lowerSearch),
          );
        }
        return true;
      })
      .sort((a, b) => {
        const getExpenseDayTime = (item: any): number => {
          const raw = item.raw_date || item.date || item.created_at || item.createdAt;
          if (raw) {
            const htmlDay = toHTMLDateString(raw);
            if (htmlDay) return parseSafeDate(htmlDay).getTime();
          }
          return 0;
        };

        const timeA = getExpenseDayTime(a);
        const timeB = getExpenseDayTime(b);
        if (timeA !== timeB) return timeB - timeA;

        const createA = a.created_at
          ? new Date(a.created_at).getTime()
          : a.createdAt
            ? new Date(a.createdAt).getTime()
            : a.updated_at
              ? new Date(a.updated_at).getTime()
              : 0;
        const createB = b.created_at
          ? new Date(b.created_at).getTime()
          : b.createdAt
            ? new Date(b.createdAt).getTime()
            : b.updated_at
              ? new Date(b.updated_at).getTime()
              : 0;
        if (createB !== createA) return createB - createA;

        return String(b.expenseNumber || b.expense_number || b.id || "").localeCompare(
          String(a.expenseNumber || a.expense_number || a.id || ""),
        );
      });
  }, [searchQuery]);
}

export function useOfflineLedger(partyId: string) {
  return useSafeLiveQuery(
    () => db.party_ledger_entries.where("party_id").equals(partyId).toArray(),
    [partyId],
  );
}

export function useOfflineCustomerTransactions(
  type: string = "payment-in",
  searchQuery: string = "",
  filterPaymentMethodId: string = "all",
  filterPartyId: string = "all",
) {
  return useSafeLiveQuery(async () => {
    // Join parties and payment methods locally
    const allParties = await db.parties.toArray();
    const partyMap = new Map(
      allParties.map((p) => [(p.id || p._id)?.toString(), p.name]),
    );

    const allMethods = await db.payment_methods.toArray();
    const methodMap = new Map(
      allMethods.map((m) => [
        (m.id || m._id)?.toString(),
        m.name || m.bankName || m.bank_name,
      ]),
    );

    const transactions = await db.party_transactions.toArray();

    return transactions
      .map((t) => {
        // Normalize snake_case (server) to camelCase (local/UI)
        const customerId = (t.customerId || t.customer_id)?.toString();
        const paymentMethodId = (
          t.paymentMethodId || t.payment_method_id
        )?.toString();
        const paymentNumber = (t.paymentNumber || t.payment_number || t.paymentNo || t.payment_no || "")?.toString();
        const paymentAmount = t.paymentAmount ?? t.payment_amount ?? 0;
        const formattedDate = t.date ? toHTMLDateString(t.date) : "";

        return {
          ...t,
          id: t.id,
          paymentNumber,
          customerId,
          paymentMethodId,
          paymentAmount,
          raw_date: t.date,
          payment_date: t.payment_date || t.date,
          date: formattedDate,
          created_at: t.created_at || t.createdAt,
          updated_at: t.updated_at || t.updatedAt,
          customerName: t.customerName || partyMap.get(customerId) || "-",
          paymentMethodName:
            t.paymentMethodName ||
            methodMap.get(paymentMethodId) ||
            (paymentMethodId === "cash"
              ? "Cash"
              : paymentMethodId === "cheque"
                ? "Cheque"
                : "-"),
        };
      })
      .filter((t) => {
        if (t.is_delete === 1 || t.is_deleted || t.status === "cancelled" || t.status === "deleted") {
          return false;
        }

        let matches = t.type === type;

        if (filterPaymentMethodId && filterPaymentMethodId !== "all") {
          matches = matches && t.paymentMethodId === filterPaymentMethodId;
        }

        if (filterPartyId && filterPartyId !== "all") {
          matches = matches && t.customerId === filterPartyId;
        }

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          matches =
            matches &&
            ((t.customerName &&
              t.customerName.toLowerCase().includes(lowerSearch)) ||
              (t.paymentNumber &&
                t.paymentNumber.toLowerCase().includes(lowerSearch)) ||
              (t.paymentMethodName &&
                t.paymentMethodName.toLowerCase().includes(lowerSearch)) ||
              (t.paymentAmount &&
                t.paymentAmount.toString().includes(searchQuery)) ||
              (t.date && t.date.includes(searchQuery)));
        }

        return matches;
      })
      .sort((a, b) => {
        // 1. Primary: Compare Transaction Date at Day level (Descending)
        const getTxnDayTime = (item: any): number => {
          const raw = item.raw_date || item.payment_date || item.date || item.created_at || item.createdAt;
          if (raw) {
            const htmlDay = toHTMLDateString(raw);
            if (htmlDay) return parseSafeDate(htmlDay).getTime();
          }
          return 0;
        };

        const timeA = getTxnDayTime(a);
        const timeB = getTxnDayTime(b);

        if (timeA !== timeB) {
          return timeB - timeA;
        }

        // 2. Secondary (Tie-Breaker): System creation timestamp (Descending)
        const createA = a.created_at ? new Date(a.created_at).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : (a.updated_at ? new Date(a.updated_at).getTime() : 0));
        const createB = b.created_at ? new Date(b.created_at).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : (b.updated_at ? new Date(b.updated_at).getTime() : 0));
        if (createB !== createA) return createB - createA;

        // 3. Tertiary: Payment number / ID (Descending)
        return (b.paymentNumber || b.payment_number || b.id || "").toString().localeCompare((a.paymentNumber || a.payment_number || a.id || "").toString());
      });
  }, [type, searchQuery, filterPaymentMethodId, filterPartyId]);
}

export function useOfflinePaymentMethods() {
  return useSafeLiveQuery(() => db.payment_methods.toArray());
}

export function useOfflinePaymentMethodsWithBalance() {
  return useSafeLiveQuery(async () => {
    const rawMethods = await db.payment_methods.toArray();
    
    // Ensure "Cash" and "Cheque" are in the list if not already present
    const methods = [...rawMethods];
    const hasCash = methods.some(m => m.id === "cash" || m.name?.toLowerCase().includes("cash") || m.bank_name?.toLowerCase().includes("cash") || m.is_default);
    if (!hasCash) {
      methods.unshift({ id: "cash", name: "Cash", bank_name: "Cash", opening_balance: 0, is_default: true });
    }
    
    const [partyTransactions, orders, purchaseBills, saleReturns, purchaseReturns, expenses, vendorTransactions, cashAdjustments] = await Promise.all([
      db.party_transactions.toArray(),
      db.orders.toArray(),
      db.purchase_bills.toArray(),
      db.sale_return_transactions.toArray(),
      db.purchase_return_transactions.toArray(),
      db.expenses.toArray(),
      db.vendor_transactions.toArray(),
      db.cash_adjustments.toArray(),
    ]);

    return methods.map(method => {
      const methodIdStr = (method.id || method._id)?.toString();
      const isCash = Boolean(method.is_default || method.bank_name?.toLowerCase().includes("cash") || method.name?.toLowerCase().includes("cash") || methodIdStr === "cash");
      const isCheque = Boolean(method.bank_name?.toLowerCase().includes("cheque") || method.name?.toLowerCase().includes("cheque") || methodIdStr === "cheque");

      const matchMethod = (val?: any) => {
        const str = val?.toString();
        if (!str) return isCash;
        if (str === methodIdStr) return true;
        if (isCash && (str.toLowerCase() === "cash" || str === "")) return true;
        if (isCheque && str.toLowerCase() === "cheque") return true;
        return false;
      };

      let currentBalance = parseFloat(method.opening_balance || method.openingBalance) || 0;

      partyTransactions.forEach(t => {
        if (matchMethod(t.paymentMethodId || t.payment_method_id)) {
          const amount = parseFloat(t.paymentAmount || t.payment_amount || t.amount) || 0;
          if (t.type === 'payment-in') currentBalance += amount;
          if (t.type === 'payment-out') currentBalance -= amount;
        }
      });
      
      vendorTransactions.forEach(t => {
        if (matchMethod(t.paymentMethodId || t.payment_method_id)) {
          const amount = parseFloat(t.paymentAmount || t.payment_amount || t.amount) || 0;
          if (t.type === 'payment-in') currentBalance += amount;
          if (t.type === 'payment-out') currentBalance -= amount;
        }
      });

      orders.forEach(o => {
        const orderMethod = (o.payment?.method || o.payment_method_id || o.paymentMethodId);
        if (matchMethod(orderMethod)) {
          const amount = parseFloat(o.payment?.paid_amount || o.paid_amount || o.paidAmount) || 0;
          currentBalance += amount; // IN
        }
      });

      purchaseBills.forEach(p => {
        const pMethod = (p.payment?.method || p.payment_method_id || p.paymentMethodId);
        if (matchMethod(pMethod)) {
          const amount = parseFloat(p.payment?.paid_amount || p.paid_amount || p.paidAmount) || 0;
          currentBalance -= amount; // OUT
        }
      });

      saleReturns.forEach(s => {
        if (s.is_delete === 1 || s.is_deleted === true) return;
        const sMethod = (s.paymentMethodId || s.payment_method_id);
        if (matchMethod(sMethod)) {
          const amount = parseFloat(s.paidAmount || s.paid_amount) || 0;
          currentBalance -= amount; // OUT
        }
      });

      purchaseReturns.forEach(pr => {
        if (pr.is_delete === 1 || pr.is_delete === "1" || pr.is_deleted === true) return;
        const prMethod = (pr.paymentMethodId || pr.payment_method_id);
        if (matchMethod(prMethod)) {
          const amount = parseFloat(pr.receivedAmount || pr.received_amount) || 0;
          currentBalance += amount; // IN (refund received from vendor)
        }
      });

      expenses.forEach(e => {
        if (
          e.source_type === "stock_adjustment" ||
          e.sourceType === "stock_adjustment" ||
          String(e.category || "").trim().toLowerCase() === "stock adjustment" ||
          String(e.id || "").startsWith("exp_adj_")
        ) {
          return;
        }
        const eMethod = (e.paymentMethodId || e.payment_method_id);
        if (matchMethod(eMethod)) {
          const amount = parseFloat(e.amount) || 0;
          currentBalance -= amount; // OUT
        }
      });

      cashAdjustments.forEach(ca => {
        if (ca.is_deleted || ca.isDeleted || ca.is_delete === 1) return;
        if (matchMethod(ca.payment_method_id || ca.paymentMethodId)) {
          const amount = parseFloat(ca.amount) || 0;
          if (ca.type === 'add') {
            currentBalance += amount; // IN
          } else if (ca.type === 'reduce') {
            currentBalance -= amount; // OUT
          }
        }
      });

      return {
        ...method,
        currentBalance: Math.round(currentBalance * 100) / 100
      };
    });
  });
}

export function useOfflineCashAdjustments(paymentMethodId?: string) {
  return useSafeLiveQuery(async () => {
    let adjustments = await db.cash_adjustments.toArray();
    adjustments = adjustments.filter(a => !a.is_deleted && !a.isDeleted && a.is_delete !== 1);
    if (paymentMethodId) {
      const isCash = paymentMethodId === "cash";
      adjustments = adjustments.filter(a => {
        const pmId = (a.payment_method_id || a.paymentMethodId)?.toString();
        if (pmId === paymentMethodId) return true;
        if (isCash && (!pmId || pmId.toLowerCase() === "cash")) return true;
        return false;
      });
    }
    return adjustments.sort((a, b) => new Date(b.date || b.created_at).getTime() - new Date(a.date || a.created_at).getTime());
  }, [paymentMethodId]);
}

export function useOfflineQuotations(searchQuery: string = "") {
  return useSafeLiveQuery(() => {
    return db.quotations
      .filter((quotation) => {
        // Filter out deleted quotations if there's a flag, otherwise assume all are valid unless deleted physically
        if (quotation.is_delete === 1) return false;

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          return Boolean(
            quotation.quotation_no?.toLowerCase().includes(lowerSearch) ||
            quotation.party_name?.toLowerCase().includes(lowerSearch),
          );
        }
        return true;
      })
      .toArray()
      .then((arr) =>
        arr.sort((a, b) => {
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        }),
      );
  }, [searchQuery]);
}

export function useOfflineSaleReturns(
  searchQuery: string = "",
  filterPaymentMethodId: string = "all",
  filterPartyId: string = "all",
) {
  return useSafeLiveQuery(async () => {
    // Join parties and payment methods locally
    const allParties = await db.parties.toArray();
    const partyMap = new Map(
      allParties.map((p) => [(p.id || p._id)?.toString(), p.name]),
    );

    const allMethods = await db.payment_methods.toArray();
    const methodMap = new Map(
      allMethods.map((m) => [
        (m.id || m._id)?.toString(),
        m.name || m.bankName || m.bank_name,
      ]),
    );

    const transactions = await db.sale_return_transactions.toArray();

    return transactions
      .map((t) => {
        const customerId = (t.customerId || t.customer_id)?.toString();
        const paymentMethodId = (
          t.paymentMethodId || t.payment_method_id
        )?.toString();
        const formattedDate = t.date ? toHTMLDateString(t.date) : "";
        const rawInvoiceDate = t.invoiceDate || t.invoice_date;

        return {
          ...t,
          id: t.id,
          customerId,
          paymentMethodId,
          returnNumber: t.returnNumber || t.return_number || "-",
          totalAmount: t.totalAmount ?? t.total_amount ?? 0,
          paidAmount: t.paidAmount ?? t.paid_amount ?? 0,
          balanceDue: t.balanceDue ?? t.balance_due ?? 0,
          invoiceNo: t.invoiceNo || t.invoice_no || "",
          invoiceDate: rawInvoiceDate ? toHTMLDateString(rawInvoiceDate) : "",
          paymentRefNo: t.paymentRefNo || t.payment_ref_no || "",
          raw_date: t.date,
          return_date: t.return_date || t.date,
          date: formattedDate,
          created_at: t.created_at || t.createdAt,
          updated_at: t.updated_at || t.updatedAt,
          customerName: t.customerName || partyMap.get(customerId) || "-",
          paymentMethodName:
            t.paymentMethodName ||
            methodMap.get(paymentMethodId) ||
            (paymentMethodId === "cash"
              ? "Cash"
              : paymentMethodId === "cheque"
                ? "Cheque"
                : "-"),
        };
      })
      .filter((t) => {
        let matches = true;

        if (t.is_delete === 1) return false;

        if (filterPaymentMethodId && filterPaymentMethodId !== "all") {
          matches = matches && t.paymentMethodId === filterPaymentMethodId;
        }

        if (filterPartyId && filterPartyId !== "all") {
          matches = matches && t.customerId === filterPartyId;
        }

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          matches =
            matches &&
            ((t.customerName &&
              t.customerName.toLowerCase().includes(lowerSearch)) ||
              (t.paymentMethodName &&
                t.paymentMethodName.toLowerCase().includes(lowerSearch)) ||
              (t.returnNumber &&
                t.returnNumber.toLowerCase().includes(lowerSearch)) ||
              (t.totalAmount &&
                t.totalAmount.toString().includes(searchQuery)) ||
              (t.date && t.date.includes(searchQuery)));
        }

        return matches;
      })
      .sort((a, b) => {
        const getReturnDayTime = (item: any): number => {
          const raw = item.raw_date || item.return_date || item.date || item.created_at || item.createdAt;
          if (raw) {
            const htmlDay = toHTMLDateString(raw);
            if (htmlDay) return parseSafeDate(htmlDay).getTime();
          }
          return 0;
        };

        const timeA = getReturnDayTime(a);
        const timeB = getReturnDayTime(b);

        if (timeA !== timeB) {
          return timeB - timeA;
        }

        const createA = a.created_at ? new Date(a.created_at).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : (a.updated_at ? new Date(a.updated_at).getTime() : 0));
        const createB = b.created_at ? new Date(b.created_at).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : (b.updated_at ? new Date(b.updated_at).getTime() : 0));
        if (createB !== createA) return createB - createA;

        return String(b.returnNumber || b.return_number || b.id || "").localeCompare(String(a.returnNumber || a.return_number || a.id || ""));
      });
  }, [searchQuery, filterPaymentMethodId, filterPartyId]);
}

export function useOfflinePurchaseReturns(
  searchQuery: string = "",
  filterPaymentMethodId: string = "all",
  filterPartyId: string = "all",
) {
  return useSafeLiveQuery(async () => {
    const allParties = await db.parties.toArray();
    const partyMap = new Map(
      allParties.map((p) => [(p.id || p._id)?.toString(), p.name]),
    );

    const allMethods = await db.payment_methods.toArray();
    const methodMap = new Map(
      allMethods.map((m) => [
        (m.id || m._id)?.toString(),
        m.name || m.bankName || m.bank_name,
      ]),
    );

    const transactions = await db.purchase_return_transactions.toArray();

    return transactions
      .map((t) => {
        const partyId = (t.partyId || t.party_id)?.toString() || "";
        const paymentMethodId = (
          t.paymentMethodId || t.payment_method_id
        )?.toString() || "";
        const formattedDate = t.date ? toHTMLDateString(t.date) : "";
        const rawBillDate = t.billDate || t.bill_date;

        const totalAmt = Number(t.totalAmount ?? t.total_amount ?? 0) || 0;
        const receivedAmt = Number(t.receivedAmount ?? t.received_amount ?? 0) || 0;
        const balDue =
          t.balanceDue ??
          t.balance_due ??
          Number((totalAmt - receivedAmt).toFixed(2));

        return {
          ...t,
          id: t.id,
          partyId,
          paymentMethodId,
          returnNumber: t.returnNumber || t.return_number || "-",
          totalAmount: totalAmt,
          receivedAmount: receivedAmt,
          balanceDue: balDue,
          billNo: t.billNo || t.bill_no || "",
          billDate: rawBillDate ? toHTMLDateString(rawBillDate) : "",
          paymentRefNo: t.paymentRefNo || t.payment_ref_no || "",
          raw_date: t.date,
          return_date: t.return_date || t.date,
          date: formattedDate,
          created_at: t.created_at || t.createdAt,
          updated_at: t.updated_at || t.updatedAt,
          partyName: t.partyName || t.party_name || partyMap.get(partyId) || "-",
          paymentMethodName:
            t.paymentMethodName ||
            t.payment_method_name ||
            methodMap.get(paymentMethodId) ||
            (paymentMethodId === "cash"
              ? "Cash"
              : paymentMethodId === "cheque"
                ? "Cheque"
                : "-"),
        };
      })
      .filter((t) => {
        if (t.is_delete === 1 || t.is_delete === "1" || t.is_deleted === true) {
          return false;
        }

        let matches = true;

        if (filterPaymentMethodId && filterPaymentMethodId !== "all") {
          matches = matches && t.paymentMethodId === filterPaymentMethodId;
        }

        if (filterPartyId && filterPartyId !== "all") {
          matches = matches && t.partyId === filterPartyId;
        }

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          matches =
            matches &&
            ((t.partyName &&
              t.partyName.toLowerCase().includes(lowerSearch)) ||
              (t.paymentMethodName &&
                t.paymentMethodName.toLowerCase().includes(lowerSearch)) ||
              (t.returnNumber &&
                t.returnNumber.toLowerCase().includes(lowerSearch)) ||
              (t.billNo &&
                t.billNo.toLowerCase().includes(lowerSearch)) ||
              (t.totalAmount &&
                t.totalAmount.toString().includes(searchQuery)) ||
              (t.date && t.date.includes(searchQuery)));
        }

        return matches;
      })
      .sort((a, b) => {
        const getReturnDayTime = (item: any): number => {
          const raw =
            item.raw_date ||
            item.return_date ||
            item.date ||
            item.created_at ||
            item.createdAt;
          if (raw) {
            const htmlDay = toHTMLDateString(raw);
            if (htmlDay) return parseSafeDate(htmlDay).getTime();
          }
          return 0;
        };

        const timeA = getReturnDayTime(a);
        const timeB = getReturnDayTime(b);

        if (timeA !== timeB) {
          return timeB - timeA;
        }

        const createA = a.created_at
          ? new Date(a.created_at).getTime()
          : a.createdAt
            ? new Date(a.createdAt).getTime()
            : a.updated_at
              ? new Date(a.updated_at).getTime()
              : 0;
        const createB = b.created_at
          ? new Date(b.created_at).getTime()
          : b.createdAt
            ? new Date(b.createdAt).getTime()
            : b.updated_at
              ? new Date(b.updated_at).getTime()
              : 0;
        if (createB !== createA) return createB - createA;

        return String(b.returnNumber || b.return_number || b.id || "").localeCompare(
          String(a.returnNumber || a.return_number || a.id || ""),
        );
      });
  }, [searchQuery, filterPaymentMethodId, filterPartyId]);
}

export function useOfflineCounterSales(
  searchQuery: string = "",
  filterType: string = "all",
  year?: number,
) {
  return useSafeLiveQuery(async () => {
    // Get all transactions, excluding invoice/order payments (Counter Sale is a
    // separate feature — order payments are tagged with order_id and belong on the invoice)
    let transactions = (await db.transactions.toArray()).filter(
      (t) => !t.order_id,
    );

    // Filter by type
    if (filterType && filterType !== "all") {
      transactions = transactions.filter((t) => t.type === filterType);
    }

    // Filter by year
    if (year) {
      transactions = transactions.filter((t) => {
        if (!t.created_at) return false;
        const tYear = new Date(t.created_at).getFullYear();
        return tYear === year;
      });
    }

    // Filter by search query (productName)
    if (searchQuery) {
      const lowerSearch = searchQuery.toLowerCase();
      transactions = transactions.filter((t) => {
        return (
          (t.productName &&
            t.productName.toLowerCase().includes(lowerSearch)) ||
          (t.customerName && t.customerName.toLowerCase().includes(lowerSearch))
        );
      });
    }

    // Process transactions and join with products if needed
    const allProducts = await db.products.toArray();
    const productMap = new Map(
      allProducts.map((p) => [(p.id || p._id)?.toString(), p]),
    );

    return transactions
      .map((t) => {
        // Get product details if productId is present and not 0 (which is "others")
        const productId = (t.productId || t.product_id)?.toString();
        let productName = t.productName || t.product_name;
        let productDescription = t.productDescription || t.product_description;

        if (productId && productId !== "0") {
          const product = productMap.get(productId);
          if (product) {
            productName = productName || product.name;
            productDescription = productDescription || product.description;
          }
        }

        return {
          ...t,
          id: t.id || t._id,
          productId,
          productName: productName || "-",
          productDescription: productDescription || "-",
          created_at: t.created_at || t.date || new Date().toISOString(),
        };
      })
      .sort((a, b) => {
        // Sort by created_at descending
        const dateA = new Date(a.created_at).getTime();
        const dateB = new Date(b.created_at).getTime();
        return dateB - dateA;
      });
  }, [searchQuery, filterType, year]);
}

export function useOfflinePurchaseBills(searchQuery: string = "") {
  return useSafeLiveQuery(async () => {
    // Join parties locally if needed, but purchase_bills might already have party_name
    const allParties = await db.parties.toArray();
    const partyMap = new Map(
      allParties.map((p) => [(p.id || p._id)?.toString(), p.name]),
    );

    const bills = await db.purchase_bills.toArray();

    return bills
      .map((b) => {
        const partyId = (b.party_id || b.partyId)?.toString();
        const purchaseNumber = (b.purchase_number || b.purchase_no || b.bill_number || "").toString();

        return {
          ...b,
          id: b.id || b._id,
          purchase_number: purchaseNumber,
          purchase_no: purchaseNumber,
          bill_number: purchaseNumber,
          party_name:
            b.party_name || b.partyName || partyMap.get(partyId) || "-",
          total_amount: b.total_amount ?? b.totalAmount ?? 0,
          paid_amount: b.paid_amount ?? b.paidAmount ?? 0,
          balance_due: b.balance_due ?? b.balanceDue ?? 0,
          is_paid: b.is_paid ?? b.isPaid ?? false,
        };
      })
      .filter((b) => {
        // Basic deletion filter
        if (b.is_delete === 1) return false;

        let matches = true;

        // Filter by search query (purchase_number, party_name, total_amount, description, etc.)
        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase().trim();
          const cleanSearch = lowerSearch.replace(/[^a-z0-9]/g, "");

          const pNum = (b.purchase_number || b.purchase_no || b.bill_number || "").toString().toLowerCase();
          const cleanPNum = pNum.replace(/[^a-z0-9]/g, "");

          const pName = (b.party_name || "").toString().toLowerCase();
          const totalAmt = (b.total_amount ?? "").toString();
          const desc = (b.description || "").toString().toLowerCase();

          const numberMatches =
            pNum.includes(lowerSearch) ||
            (cleanSearch.length > 0 && cleanPNum.includes(cleanSearch));

          const partyMatches = pName.includes(lowerSearch);
          const amountMatches = totalAmt.includes(lowerSearch);
          const descMatches = desc.includes(lowerSearch);

          const itemsMatch = Array.isArray(b.items) && b.items.some((item: any) =>
            (item.product_name || item.name || "").toString().toLowerCase().includes(lowerSearch)
          );

          matches = numberMatches || partyMatches || amountMatches || descMatches || itemsMatch;
        }

        return matches;
      })
      .sort((a, b) => {
        // 1. Primary: Compare Bill / Purchase Date at Day level (Descending)
        const getBillDayTime = (bill: any) => {
          const raw = bill.bill_date || bill.date || bill.purchase_date || bill.created_at;
          if (!raw) return 0;
          const htmlDay = toHTMLDateString(raw);
          return htmlDay ? parseSafeDate(htmlDay).getTime() : 0;
        };
        const dateA = getBillDayTime(a);
        const dateB = getBillDayTime(b);
        if (dateB !== dateA) return dateB - dateA;

        // 2. Secondary (Tie-Breaker): System creation timestamp (Descending)
        const createA = a.created_at ? new Date(a.created_at).getTime() : (a.updated_at ? new Date(a.updated_at).getTime() : 0);
        const createB = b.created_at ? new Date(b.created_at).getTime() : (b.updated_at ? new Date(b.updated_at).getTime() : 0);
        if (createB !== createA) return createB - createA;

        // 3. Tertiary: Purchase Number or ID
        return (b.purchase_number || b.purchase_no || b.id || "").toString().localeCompare((a.purchase_number || a.purchase_no || a.id || "").toString());
      });
  }, [searchQuery]);
}

export function useOfflineRoles(searchQuery: string = "") {
  return useSafeLiveQuery(async () => {
    const roles = await db.roles
      .filter((role) => {
        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          return Boolean(role.name?.toLowerCase().includes(lowerSearch));
        }
        return true;
      })
      .toArray();
      
    const rolePermissions = await db.role_permissions.toArray();
    const permissions = await db.permissions.toArray();

    return roles.map(role => {
      const roleId = role.id || role._id;
      let perms: string[] = [];

      // If permissions were saved directly to the role object offline
      if (role.permissions && Array.isArray(role.permissions)) {
        perms = role.permissions;
      } else {
        const myPerms = rolePermissions.filter(rp => 
          String(rp.role_id) === String(roleId) || String(rp.role_id) === String(role._id)
        );
        perms = myPerms.map(rp => {
          const p = permissions.find(ap => 
            String(ap.id) === String(rp.permission_id) || String(ap._id) === String(rp.permission_id)
          );
          return p ? `${p.module_code}.${p.action}` : null;
        }).filter(Boolean) as string[];
      }

      return {
        ...role,
        permissions: perms
      };
    });
  }, [searchQuery]);
}

export function useOfflineModules() {
  return useSafeLiveQuery(async () => {
    const modules = await db.modules.toArray();
    const permissions = await db.permissions.toArray();

    return modules.filter(mod => mod.isActive !== false).map(mod => {
      const actions = permissions
        .filter(p => p.module_code === mod.code && p.isActive !== false)
        .map(p => p.action);
        
      return {
        ...mod,
        actions
      };
    });
  });
}

export function useOfflinePermissions() {
  return useSafeLiveQuery(() => db.permissions.toArray());
}

export function useOfflineStaff(searchQuery: string = "") {
  return useSafeLiveQuery(async () => {
    const users = await db.users.toArray();
    const userRoles = await db.user_roles.toArray();
    const roles = await db.roles.toArray();

    // Map role names to users based on user_roles
    return users
      .filter(user => {
        // Must be staff (has a role mapping, or legacy role="staff")
        const myRoles = userRoles.filter(ur => (String(ur.user_id) === String(user.id) || String(ur.user_id) === String(user._id)));
        const isStaff = myRoles.length > 0 || user.role === "staff";
        if (!isStaff) return false;

        if (searchQuery) {
          const lowerSearch = searchQuery.toLowerCase();
          return Boolean(
            user.name?.toLowerCase().includes(lowerSearch) ||
            user.email?.toLowerCase().includes(lowerSearch) ||
            user.phone?.includes(searchQuery)
          );
        }
        return true;
      })
      .map(user => {
        // Find user role mappings
        const myRoles = userRoles.filter(ur => (String(ur.user_id) === String(user.id) || String(ur.user_id) === String(user._id)));
        const firstRoleMapping = myRoles[0];
        
        let roleName = "Unknown";
        if (firstRoleMapping) {
          const matchedRole = roles.find(r => (String(r.id) === String(firstRoleMapping.role_id) || String(r._id) === String(firstRoleMapping.role_id)));
          if (matchedRole) roleName = matchedRole.name;
        }

        return {
          ...user,
          role_id: firstRoleMapping?.role_id || null,
          roles: myRoles.map(ur => {
            const r = roles.find(rl => (String(rl.id) === String(ur.role_id) || String(rl._id) === String(ur.role_id)));
            return r ? r.name : "Unknown";
          }),
          roleData: myRoles.map(ur => roles.find(r => (String(r.id) === String(ur.role_id) || String(r._id) === String(ur.role_id)))).filter(Boolean),
          role_name: roleName
        };
      })
      .reduce((acc, current) => {
        // Deduplicate by email to remove pending invites if a real user exists
        if (current.email) {
          const existingIndex = acc.findIndex((u: any) => u.email === current.email);
          if (existingIndex >= 0) {
            const existing = acc[existingIndex];
            if (!current.is_pending && existing.is_pending) {
              acc[existingIndex] = current;
            }
            return acc;
          }
        }
        acc.push(current);
        return acc;
      }, [] as any[]);
  }, [searchQuery]);
}
