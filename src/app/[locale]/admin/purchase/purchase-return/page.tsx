"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Loader2Icon,
  PlusCircle,
  Trash2,
  SearchIcon,
  FilePenIcon,
  FilterIcon,
  XIcon,
} from "lucide-react";
import { Pagination } from "@/components/ui/pagination";
import { db } from "@/lib/db/offline-db";
import {
  useOfflineProducts,
  useOfflinePurchaseReturns,
  useOfflineCustomers,
  useOfflinePaymentMethodsWithBalance,
} from "@/lib/hooks/useOfflineData";
import { SyncEngine } from "@/lib/sync/sync-engine";
import { useDebounce } from "@/hooks/use-debounce";
import { formatCurrencyString } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/ui/numeric-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProductDropdown } from "@/components/dropdown/product-dropdown";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { ErrorDialog } from "@/components/dialogs/error-dialog";
import { PartyDropdown } from "@/components/dropdown/party-dropdown";
import { PaymentMethodDropdown } from "@/components/dropdown/payment-method-dropdown";
import { DatePicker } from "@/components/ui/date-picker";
import {
  formatReadableDate,
  getTodayHTMLDate,
  safeDate,
  toHTMLDateString,
  toSafeISOString,
} from "@/lib/date-utils";
import { usePermissions } from "@/hooks/use-permissions";

type ProductOption = {
  id: string | number;
  name: string;
  cost_price?: number;
  costPrice?: number;
  purchase_price?: number;
  purchasePrice?: number;
  in_stock?: number;
  quantity?: number;
};

type ReturnItem = {
  id: string;
  productId: string;
  itemName: string;
  quantity: string;
  rate: string;
};

export type PurchaseReturnTransaction = {
  id: string;
  returnNumber: string;
  partyId: string;
  partyName: string;
  items: Array<{
    id: string;
    productId?: string;
    itemName: string;
    quantity: number;
    rate: number;
    amount: number;
  }>;
  totalAmount: number;
  receivedAmount: number;
  balanceDue: number;
  paymentMethodId: string;
  paymentMethodName: string;
  paymentRefNo: string;
  billNo: string;
  billDate: string;
  date: string;
  return_date?: string;
  created_at?: string;
  updated_at?: string;
};

function generateReturnNumber() {
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1000)
    .toString()
    .padStart(3, "0");
  return `DRN-${timestamp}-${random}`;
}

function createItem(): ReturnItem {
  return {
    id: `${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    productId: "",
    itemName: "",
    quantity: "1",
    rate: "",
  };
}

function parseNumericInput(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getLineAmount(item: ReturnItem): number {
  return Number(
    (parseNumericInput(item.quantity) * parseNumericInput(item.rate)).toFixed(2)
  );
}

export default function PurchaseReturnPage() {
  const locale = useLocale();
  const t = useTranslations("purchaseReturn");
  const tCommon = useTranslations("common");
  const { can } = usePermissions();

  const rawProducts = useOfflineProducts() || [];
  const products = useMemo<ProductOption[]>(() => {
    return rawProducts.map((item: any) => ({
      id: String(item.id ?? item._id ?? ""),
      name: String(item.name ?? ""),
      cost_price: Number(item.cost_price ?? item.purchase_price ?? 0) || 0,
      costPrice: Number(item.cost_price ?? item.purchase_price ?? 0) || 0,
      purchase_price: Number(item.purchase_price ?? item.cost_price ?? 0) || 0,
      purchasePrice: Number(item.purchase_price ?? item.cost_price ?? 0) || 0,
      in_stock: Number(item.in_stock ?? item.quantity ?? 0) || 0,
      quantity: Number(item.quantity ?? item.in_stock ?? 0) || 0,
    }));
  }, [rawProducts]);

  const [isPageLoading] = useState(false);
  const [error] = useState<string | null>(null);

  // Pagination & Search states
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebounce(searchTerm, 500);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transactionToDelete, setTransactionToDelete] =
    useState<PurchaseReturnTransaction | null>(null);
  const [filters, setFilters] = useState({
    paymentMethod: "all",
    party: "all",
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorDialog, setErrorDialog] = useState<{
    open: boolean;
    title?: string;
    message: string;
    isSuccess?: boolean;
  }>({ open: false, message: "" });

  // Form states
  const [formReturnNumber, setFormReturnNumber] = useState(generateReturnNumber());
  const [formPartyId, setFormPartyId] = useState("");
  const [formDate, setFormDate] = useState(() => getTodayHTMLDate());
  const [formBillDate, setFormBillDate] = useState("");
  const [formBillNo, setFormBillNo] = useState("");
  const [formItems, setFormItems] = useState<ReturnItem[]>([createItem()]);
  const [formReceivedAmount, setFormReceivedAmount] = useState("0");
  const [formPaymentMethodId, setFormPaymentMethodId] = useState("");
  const [formPaymentRefNo, setFormPaymentRefNo] = useState("");

  const lineTotals = useMemo(
    () => formItems.map((item) => getLineAmount(item)),
    [formItems]
  );

  const totalAmount = useMemo(
    () => Number(lineTotals.reduce((sum, amount) => sum + amount, 0).toFixed(2)),
    [lineTotals]
  );

  const receivedAmount = useMemo(() => {
    const numeric = parseNumericInput(formReceivedAmount);
    return Number(numeric.toFixed(2));
  }, [formReceivedAmount]);

  const balanceDue = useMemo(
    () => Number((totalAmount - receivedAmount).toFixed(2)),
    [totalAmount, receivedAmount]
  );

  const offlineParties = useOfflineCustomers() || [];
  const parties = useMemo(() => {
    return offlineParties.filter((c: any) => c.is_delete !== 1);
  }, [offlineParties]);

  const [filterPartyPage, setFilterPartyPage] = useState(1);
  const displayParties = useMemo(() => {
    return parties.slice(0, filterPartyPage * 50);
  }, [parties, filterPartyPage]);
  const hasMoreFilterParties = displayParties.length < parties.length;

  const offlinePaymentMethods = useOfflinePaymentMethodsWithBalance() || [];

  const paymentMethods = useMemo(() => {
    const list = offlinePaymentMethods
      .map((item: any) => ({
        id: item.id || item._id,
        name: item.bankName || item.name || item.bank_name,
        bankDetails: item.bankDetails || item.bank_details,
        currentBalance:
          typeof item.currentBalance === "number" ? item.currentBalance : 0,
        is_default: item.is_default,
      }))
      .filter((item: any) => item.id && item.name);

    const cashAccount = list.find(
      (m: any) =>
        m.id === "cash" ||
        m.name?.toLowerCase().includes("cash") ||
        m.is_default
    );
    const cashBalance = cashAccount ? cashAccount.currentBalance : 0;

    const allMethods = [
      { id: "cash", name: "Cash", currentBalance: cashBalance },
      { id: "cheque", name: "Cheque", currentBalance: 0 },
      ...list,
    ];

    const uniqueMap = new Map();
    allMethods.forEach((m) => {
      if (
        !uniqueMap.has(m.id) ||
        (m.currentBalance !== 0 && uniqueMap.get(m.id).currentBalance === 0)
      ) {
        uniqueMap.set(m.id, m);
      }
    });
    return Array.from(uniqueMap.values());
  }, [offlinePaymentMethods]);

  const selectedMethodBalance = useMemo(() => {
    if (!formPaymentMethodId) return null;
    const found = paymentMethods.find((p: any) => p.id === formPaymentMethodId);
    return found ? Number(found.currentBalance) || 0 : 0;
  }, [formPaymentMethodId, paymentMethods]);

  const rawOfflineTransactions = useOfflinePurchaseReturns(
    debouncedSearch,
    filters.paymentMethod,
    filters.party
  );
  const loading = rawOfflineTransactions === undefined;

  const allFilteredTransactions = useMemo<PurchaseReturnTransaction[]>(() => {
    if (!rawOfflineTransactions) return [];
    return [...rawOfflineTransactions].sort((a: any, b: any) => {
      const getDayTime = (entry: any): number => {
        const raw =
          entry.date ||
          entry.return_date ||
          entry.raw_date ||
          entry.created_at ||
          entry.createdAt;
        if (raw) {
          const parsed = safeDate(raw, new Date(0));
          if (!isNaN(parsed.getTime()) && parsed.getTime() > 0) {
            return new Date(
              parsed.getFullYear(),
              parsed.getMonth(),
              parsed.getDate()
            ).getTime();
          }
        }
        return 0;
      };
      const timeA = getDayTime(a);
      const timeB = getDayTime(b);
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

      return String(b.returnNumber || b.return_number || b.id || "").localeCompare(
        String(a.returnNumber || a.return_number || a.id || "")
      );
    }) as PurchaseReturnTransaction[];
  }, [rawOfflineTransactions]);

  const totalPages = Math.ceil(allFilteredTransactions.length / pageSize) || 1;
  const transactions = allFilteredTransactions.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, pageSize, filters]);

  const resetForm = useCallback(() => {
    setFormReturnNumber(generateReturnNumber());
    setFormPartyId("");
    setFormDate(getTodayHTMLDate());
    setFormBillDate("");
    setFormBillNo("");
    setFormItems([createItem()]);
    setFormReceivedAmount("0");
    setFormPaymentMethodId("");
    setFormPaymentRefNo("");
    setSelectedId(null);
  }, []);

  const updateFormItem = <K extends keyof ReturnItem>(
    id: string,
    key: K,
    value: ReturnItem[K]
  ) => {
    setFormItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [key]: value } : item))
    );
  };

  const handleSelectProduct = (
    lineId: string,
    productId: string,
    selectedProd?: any
  ) => {
    const product =
      selectedProd || products.find((item) => String(item.id) === String(productId));
    if (!product) return;

    // For Purchase Return, default rate is product's cost_price / purchase_price
    const resolvedCostRate =
      Number(product.cost_price) ||
      Number(product.costPrice) ||
      Number(product.purchase_price) ||
      Number(product.purchasePrice) ||
      0;

    setFormItems((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              productId,
              itemName: product.name,
              rate: resolvedCostRate > 0 ? resolvedCostRate.toString() : line.rate,
            }
          : line
      )
    );
  };

  const addItemRow = () => {
    setFormItems((prev) => [...prev, createItem()]);
  };

  const removeItemRow = (id: string) => {
    setFormItems((prev) =>
      prev.length > 1 ? prev.filter((item) => item.id !== id) : prev
    );
  };

  const validateForm = () => {
    if (!formReturnNumber.trim() || !formPartyId || !formPaymentMethodId) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("allFieldsRequired"),
      });
      return false;
    }

    const hasInvalidItem = formItems.some((item) => {
      const quantity = parseNumericInput(item.quantity);
      const rate = parseNumericInput(item.rate);
      return !item.itemName.trim() || quantity <= 0 || rate < 0 || quantity * rate <= 0;
    });

    if (hasInvalidItem) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("itemValidationError"),
      });
      return false;
    }

    if (totalAmount <= 0) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("amountRequired"),
      });
      return false;
    }

    if (receivedAmount < 0 || receivedAmount > totalAmount) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("receivedAmountValidationError"),
      });
      return false;
    }

    return true;
  };

  const buildPayload = () => {
    const finalDateISO = toSafeISOString(formDate);
    const billDateISO = formBillDate ? toSafeISOString(formBillDate) : "";
    return {
      returnNumber: formReturnNumber.trim(),
      partyId: formPartyId,
      date: finalDateISO,
      return_date: finalDateISO,
      billDate: billDateISO,
      billNo: formBillNo.trim(),
      items: formItems.map((item) => ({
        id: item.id,
        productId: item.productId || undefined,
        itemName: item.itemName.trim(),
        quantity: Number(parseNumericInput(item.quantity).toFixed(2)),
        rate: Number(parseNumericInput(item.rate).toFixed(2)),
        amount: Number(getLineAmount(item).toFixed(2)),
      })),
      totalAmount,
      receivedAmount,
      balanceDue,
      paymentMethodId: formPaymentMethodId,
      paymentRefNo: formPaymentRefNo.trim(),
    };
  };

  const handleAdd = useCallback(async () => {
    if (!validateForm()) return;

    setIsSaving(true);
    try {
      const payload = buildPayload();
      const party = parties.find((c: any) => c.id === formPartyId);
      const pm = paymentMethods.find((p: any) => p.id === formPaymentMethodId);
      const newId = `local_pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const now = new Date().toISOString();

      const { applyOfflinePurchaseReturnOutward } = await import(
        "@/lib/db/offline-stock-manager"
      );
      const enrichedItems = await applyOfflinePurchaseReturnOutward({
        items: payload.items,
      });

      await db.purchase_return_transactions.put({
        ...payload,
        items: enrichedItems,
        id: newId,
        local_id: newId,
        return_number: payload.returnNumber,
        party_id: formPartyId,
        partyId: formPartyId,
        party_name: party?.name ?? "",
        partyName: party?.name ?? "",
        total_amount: totalAmount,
        totalAmount: totalAmount,
        received_amount: receivedAmount,
        receivedAmount: receivedAmount,
        balance_due: balanceDue,
        balanceDue: balanceDue,
        payment_method_id: formPaymentMethodId,
        paymentMethodId: formPaymentMethodId,
        payment_method_name: pm?.name ?? "",
        paymentMethodName: pm?.name ?? "",
        payment_ref_no: payload.paymentRefNo,
        bill_no: payload.billNo,
        bill_date: payload.billDate || null,
        is_delete: 0,
        is_deleted: false,
        created_at: now,
        updated_at: now,
      });

      // Offline Party Balance: goods returned (+totalAmount), refund received (-receivedAmount)
      const { updateOfflinePartyBalance } = await import(
        "@/lib/ledger/offline-ledger"
      );
      const netPartyDelta = Number((totalAmount - receivedAmount).toFixed(2));
      await updateOfflinePartyBalance(formPartyId, netPartyDelta);

      await SyncEngine.queueOperation(
        "purchase_return_transactions",
        "POST",
        `/${locale}/api/purchase-return-transactions`,
        { ...payload, localId: newId, partyName: party?.name ?? "" },
        newId
      );

      setShowAddDialog(false);
      resetForm();
      setErrorDialog({
        open: true,
        title: tCommon("success"),
        message: t("createdSuccess"),
        isSuccess: true,
      });
    } catch (err) {
      setErrorDialog({
        open: true,
        title: t("error"),
        message: err instanceof Error ? err.message : t("failedToCreate"),
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    locale,
    formPartyId,
    formPaymentMethodId,
    parties,
    paymentMethods,
    resetForm,
    t,
    tCommon,
    balanceDue,
    totalAmount,
    receivedAmount,
    formDate,
    formBillDate,
    formBillNo,
    formItems,
    formPaymentRefNo,
    formReturnNumber,
  ]);

  const handleEdit = useCallback(async () => {
    if (!selectedId) return;
    if (!validateForm()) return;

    setIsSaving(true);
    try {
      const payload = buildPayload();
      const party = parties.find((c: any) => c.id === formPartyId);
      const pm = paymentMethods.find((p: any) => p.id === formPaymentMethodId);
      const now = new Date().toISOString();

      const existing = await db.purchase_return_transactions.get(selectedId);
      if (existing) {
        const {
          reverseOfflinePurchaseReturnOutward,
          applyOfflinePurchaseReturnOutward,
        } = await import("@/lib/db/offline-stock-manager");

        // 1. Revert old stock & valuation
        if (Array.isArray(existing.items) && existing.items.length > 0) {
          await reverseOfflinePurchaseReturnOutward({ items: existing.items });
        }

        // 2. Apply new stock & valuation
        const enrichedItems = await applyOfflinePurchaseReturnOutward({
          items: payload.items,
        });

        await db.purchase_return_transactions.update(selectedId, {
          ...existing,
          ...payload,
          items: enrichedItems,
          return_number: payload.returnNumber,
          party_id: formPartyId,
          partyId: formPartyId,
          party_name: party?.name ?? "",
          partyName: party?.name ?? "",
          total_amount: totalAmount,
          totalAmount: totalAmount,
          received_amount: receivedAmount,
          receivedAmount: receivedAmount,
          balance_due: balanceDue,
          balanceDue: balanceDue,
          payment_method_id: formPaymentMethodId,
          paymentMethodId: formPaymentMethodId,
          payment_method_name: pm?.name ?? "",
          paymentMethodName: pm?.name ?? "",
          payment_ref_no: payload.paymentRefNo,
          bill_no: payload.billNo,
          bill_date: payload.billDate || null,
          created_at: existing.created_at || now,
          updated_at: now,
        });

        // 3. Update offline party balance (handles party change cleanly)
        const { updateOfflinePartyBalance } = await import(
          "@/lib/ledger/offline-ledger"
        );
        const oldTotal = Number(
          existing.totalAmount ?? existing.total_amount ?? existing.return_amount ?? 0
        );
        const oldReceived = Number(
          existing.receivedAmount ?? existing.received_amount ?? 0
        );
        const oldPartyId = (existing.partyId || existing.party_id)?.toString() || formPartyId;
        const oldNetDelta = oldTotal - oldReceived;
        const newNetDelta = totalAmount - receivedAmount;

        if (oldPartyId !== formPartyId) {
          await updateOfflinePartyBalance(oldPartyId, -oldNetDelta);
          await updateOfflinePartyBalance(formPartyId, newNetDelta);
        } else {
          await updateOfflinePartyBalance(formPartyId, newNetDelta - oldNetDelta);
        }

        const isMongoId = /^[0-9a-fA-F]{24}$/.test(selectedId);
        if (!isMongoId) {
          const pendingPost = await db.syncQueue
            .where("localId")
            .equals(selectedId)
            .first();
          if (pendingPost && pendingPost.method === "POST") {
            pendingPost.data = {
              ...payload,
              localId: selectedId,
              partyName: party?.name ?? "",
            };
            pendingPost.status = "pending";
            await db.syncQueue.put(pendingPost);
          } else {
            await SyncEngine.queueOperation(
              "purchase_return_transactions",
              "PUT",
              `/${locale}/api/purchase-return-transactions/${selectedId}`,
              { ...payload, partyName: party?.name ?? "" },
              selectedId
            );
          }
        } else {
          await SyncEngine.queueOperation(
            "purchase_return_transactions",
            "PUT",
            `/${locale}/api/purchase-return-transactions/${selectedId}`,
            { ...payload, partyName: party?.name ?? "" },
            selectedId
          );
        }
      }

      setShowEditDialog(false);
      resetForm();
      setErrorDialog({
        open: true,
        title: tCommon("success"),
        message: t("updatedSuccess"),
        isSuccess: true,
      });
    } catch (err) {
      setErrorDialog({
        open: true,
        title: t("error"),
        message: err instanceof Error ? err.message : t("failedToUpdate"),
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    locale,
    selectedId,
    formPartyId,
    formPaymentMethodId,
    parties,
    paymentMethods,
    resetForm,
    t,
    tCommon,
    balanceDue,
    totalAmount,
    receivedAmount,
    formDate,
    formBillDate,
    formBillNo,
    formItems,
    formPaymentRefNo,
    formReturnNumber,
  ]);

  const handleDelete = useCallback(async () => {
    if (!transactionToDelete) return;
    setIsDeleting(true);
    try {
      const existing = await db.purchase_return_transactions.get(
        transactionToDelete.id
      );
      if (existing && existing.is_delete !== 1 && existing.is_deleted !== true) {
        // 1. Revert offline stock & valuation
        const { reverseOfflinePurchaseReturnOutward } = await import(
          "@/lib/db/offline-stock-manager"
        );
        if (Array.isArray(existing.items) && existing.items.length > 0) {
          await reverseOfflinePurchaseReturnOutward({ items: existing.items });
        }

        await db.purchase_return_transactions.update(transactionToDelete.id, {
          ...existing,
          is_delete: 1,
          is_deleted: true,
          updated_at: new Date().toISOString(),
        });

        // 2. Revert offline party balance
        const { updateOfflinePartyBalance } = await import(
          "@/lib/ledger/offline-ledger"
        );
        const oldTotal = Number(
          existing.totalAmount ?? existing.total_amount ?? existing.return_amount ?? 0
        );
        const oldReceived = Number(
          existing.receivedAmount ?? existing.received_amount ?? 0
        );
        const targetPartyId = (
          existing.partyId ||
          existing.party_id ||
          transactionToDelete.partyId
        )?.toString();
        if (targetPartyId) {
          await updateOfflinePartyBalance(targetPartyId, -(oldTotal - oldReceived));
        }

        const isMongoId = /^[0-9a-fA-F]{24}$/.test(transactionToDelete.id);
        let removedPendingCreate = false;
        if (!isMongoId) {
          const pendingPost = await db.syncQueue
            .where("localId")
            .equals(transactionToDelete.id)
            .first();
          if (pendingPost && pendingPost.method === "POST" && pendingPost.id) {
            await db.syncQueue.delete(pendingPost.id);
            removedPendingCreate = true;
          }
        }

        if (!removedPendingCreate) {
          const retNo = existing.return_number || existing.returnNumber || "";
          await SyncEngine.queueOperation(
            "purchase_return_transactions",
            "DELETE",
            `/${locale}/api/purchase-return-transactions/${transactionToDelete.id}${retNo ? `?return_number=${encodeURIComponent(retNo)}` : ""}`,
            {},
            transactionToDelete.id
          );
        }
      }

      setShowDeleteDialog(false);
      setTransactionToDelete(null);
      setErrorDialog({
        open: true,
        title: tCommon("success"),
        message: t("deletedSuccess"),
        isSuccess: true,
      });
    } catch (err) {
      setErrorDialog({
        open: true,
        title: t("error"),
        message: err instanceof Error ? err.message : t("failedToDelete"),
      });
    } finally {
      setIsDeleting(false);
    }
  }, [locale, transactionToDelete, t, tCommon]);

  const openAddDialog = () => {
    resetForm();
    setShowAddDialog(true);
  };

  const openEditDialog = (item: PurchaseReturnTransaction) => {
    setSelectedId(item.id);
    setFormReturnNumber(item.returnNumber || generateReturnNumber());
    setFormPartyId(item.partyId);
    setFormDate(
      toHTMLDateString((item as any).raw_date || item.date) || getTodayHTMLDate()
    );
    setFormBillDate(item.billDate ? toHTMLDateString(item.billDate) : "");
    setFormBillNo(item.billNo || "");

    let parsedItems = item.items;
    if (typeof parsedItems === "string") {
      try {
        parsedItems = JSON.parse(parsedItems);
      } catch {
        parsedItems = [];
      }
    }

    setFormItems(
      parsedItems?.length
        ? parsedItems.map((line: any, index: number) => ({
            id: line.id || `${item.id}-${index}`,
            productId: (line.productId || line.product_id || "").toString(),
            itemName: line.itemName || line.item_name || "",
            quantity: String(line.quantity ?? 1),
            rate: String(line.rate ?? 0),
          }))
        : [createItem()]
    );
    setFormReceivedAmount(String(item.receivedAmount ?? 0));
    setFormPaymentMethodId(item.paymentMethodId);
    setFormPaymentRefNo(item.paymentRefNo || "");
    setShowEditDialog(true);
  };

  const renderForm = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label>{t("debitNote")}</Label>
          <Input
            value={formReturnNumber}
            onChange={(e) => setFormReturnNumber(e.target.value)}
            placeholder={t("returnNumberPlaceholder")}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("date")}</Label>
          <DatePicker value={formDate} onChange={(val) => setFormDate(val)} />
        </div>
        <div className="space-y-2">
          <Label>{t("party")}</Label>
          <PartyDropdown
            value={formPartyId}
            onValueChange={(id) => setFormPartyId(id)}
            placeholder={t("selectParty")}
            enableSearch={true}
            searchPlaceholder={tCommon("searchCustomer")}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("paymentMethod")}</Label>
          <PaymentMethodDropdown
            value={formPaymentMethodId}
            onValueChange={(id) => setFormPaymentMethodId(id)}
            placeholder={t("selectPaymentMethod")}
            enableSearch={true}
            searchPlaceholder={tCommon("searchPaymentMethods")}
            noResultsText={t("noPaymentMethodsFound")}
            addButtonPosition="bottom"
          />
          {selectedMethodBalance !== null && (
            <div className="text-xs flex items-center justify-between pt-1 px-1">
              <span className="text-muted-foreground">
                {t("availableBalance") || "Available Balance"}:
              </span>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                Rs.{" "}
                {selectedMethodBalance.toLocaleString("en-PK", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Label>{t("billDate")}</Label>
          <DatePicker
            value={formBillDate}
            onChange={(val) => setFormBillDate(val)}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("billNo")}</Label>
          <Input
            value={formBillNo}
            onChange={(e) => setFormBillNo(e.target.value)}
            placeholder={t("billNoPlaceholder")}
          />
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Label className="text-base font-bold">{t("items")}</Label>
          <Button type="button" variant="outline" size="sm" onClick={addItemRow}>
            <PlusCircle className="w-4 h-4 mr-2" />
            {t("addItems")}
          </Button>
        </div>

        <div className="border rounded-lg overflow-hidden">
          {/* Desktop View: Table */}
          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="min-w-[180px]">{t("selectProduct")}</TableHead>
                  <TableHead className="min-w-[180px]">{t("itemName")}</TableHead>
                  <TableHead className="w-[110px]">{t("qty")}</TableHead>
                  <TableHead className="w-[130px]">{t("rate")}</TableHead>
                  <TableHead className="w-[120px]">{t("amount")}</TableHead>
                  <TableHead className="w-[50px]"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {formItems.map((item, index) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <ProductDropdown
                        value={item.productId}
                        onValueChange={(value, prod) =>
                          handleSelectProduct(String(item.id), value, prod)
                        }
                        placeholder={tCommon("searchProduct")}
                        enableSearch={true}
                        searchPlaceholder={
                          tCommon("searchProduct") || "Search product..."
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        value={item.itemName}
                        onChange={(e) =>
                          updateFormItem(item.id, "itemName", e.target.value)
                        }
                        placeholder={t("itemNamePlaceholder")}
                      />
                    </TableCell>
                    <TableCell>
                      <NumericInput
                        min="0"
                        value={item.quantity}
                        onChange={(e) =>
                          updateFormItem(item.id, "quantity", e.target.value)
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <NumericInput
                        min="0"
                        value={item.rate}
                        onChange={(e) =>
                          updateFormItem(item.id, "rate", e.target.value)
                        }
                      />
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap text-primary">
                      {formatCurrencyString(lineTotals[index] || 0)}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="icon"
                        variant="danger"
                        onClick={() => removeItemRow(item.id)}
                        disabled={formItems.length === 1}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile View: Cards */}
          <div className="md:hidden divide-y">
            {formItems.map((item, index) => (
              <div key={item.id} className="p-4 space-y-4 bg-card">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm bg-primary/10 text-primary px-2 py-1 rounded">
                    Item #{index + 1}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="danger"
                    onClick={() => removeItemRow(item.id)}
                    disabled={formItems.length === 1}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("selectProduct")}</Label>
                    <ProductDropdown
                      value={item.productId}
                      onValueChange={(value, prod) =>
                        handleSelectProduct(String(item.id), value, prod)
                      }
                      placeholder={tCommon("searchProduct")}
                      enableSearch={true}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("itemName")}</Label>
                    <Input
                      value={item.itemName}
                      onChange={(e) =>
                        updateFormItem(item.id, "itemName", e.target.value)
                      }
                      placeholder={t("itemNamePlaceholder")}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t("qty")}</Label>
                      <NumericInput
                        min="0"
                        value={item.quantity}
                        onChange={(e) =>
                          updateFormItem(item.id, "quantity", e.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t("rate")}</Label>
                      <NumericInput
                        min="0"
                        value={item.rate}
                        onChange={(e) =>
                          updateFormItem(item.id, "rate", e.target.value)
                        }
                      />
                    </div>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t text-sm font-medium">
                    <span className="text-muted-foreground">{t("amount")}:</span>
                    <span className="text-primary font-bold text-base">
                      {formatCurrencyString(lineTotals[index] || 0)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-muted/30 rounded-lg">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("totalAmount")}
          </Label>
          <div className="text-xl font-bold text-primary">
            {formatCurrencyString(totalAmount)}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("receivedAmount")}
          </Label>
          <NumericInput
            min="0"
            value={formReceivedAmount}
            onChange={(e) => setFormReceivedAmount(e.target.value)}
            className="h-10 text-lg font-semibold"
            placeholder="0"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("balanceDue")}
          </Label>
          <div className="text-xl font-bold text-orange-600">
            {formatCurrencyString(balanceDue)}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("paymentRefNo")}
          </Label>
          <Input
            value={formPaymentRefNo}
            onChange={(e) => setFormPaymentRefNo(e.target.value)}
            placeholder={t("paymentRefNoPlaceholder")}
            className="h-10"
          />
        </div>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="h-[80vh] flex items-center justify-center">
        <Loader2Icon className="mx-auto h-12 w-12 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <Card>
          <CardContent>
            <p className="text-red-500">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            {t("pageDescription")}
          </p>
        </div>
        {can("purchase", "create_purchase_return") && (
          <Button
            size="sm"
            onClick={openAddDialog}
            className="h-9 text-xs px-3 shrink-0"
          >
            <PlusCircle className="w-3.5 h-3.5 mr-1" />
            <span>{t("addPurchaseReturn")}</span>
          </Button>
        )}
      </div>

      <Card className="flex flex-col gap-6 p-4 sm:p-6 shadow-md overflow-hidden">
        <CardHeader className="p-0">
          <div className="flex items-center justify-between gap-2 w-full">
            <div className="relative flex-1 min-w-0">
              <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder={t("searchPlaceholder") || "Search transactions..."}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 pr-9 h-9 text-xs sm:text-sm w-full"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              )}
            </div>
            <DropdownMenu
              onOpenChange={(open) => {
                if (open) setFilterPartyPage(1);
              }}
            >
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1 h-9 px-2.5 sm:px-3 text-xs shrink-0"
                >
                  <FilterIcon className="h-3.5 w-3.5" />
                  <span>{tCommon("filter")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 max-h-80 overflow-y-auto"
                onScroll={(e) => {
                  const target = e.currentTarget;
                  if (
                    target.scrollHeight - target.scrollTop <=
                    target.clientHeight + 20
                  ) {
                    if (hasMoreFilterParties) {
                      setFilterPartyPage((prev) => prev + 1);
                    }
                  }
                }}
              >
                <DropdownMenuLabel>
                  {t("filterByPaymentMethod")}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={filters.paymentMethod === "all"}
                  onCheckedChange={(checked) =>
                    checked &&
                    setFilters((f) => ({ ...f, paymentMethod: "all" }))
                  }
                >
                  {t("allPaymentMethods")}
                </DropdownMenuCheckboxItem>
                {paymentMethods.map((pm: any) => (
                  <DropdownMenuCheckboxItem
                    key={pm.id}
                    checked={filters.paymentMethod === pm.id}
                    onCheckedChange={(checked) =>
                      checked &&
                      setFilters((f) => ({ ...f, paymentMethod: pm.id }))
                    }
                  >
                    {pm.name}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("filterByParty")}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={filters.party === "all"}
                  onCheckedChange={(checked) =>
                    checked && setFilters((f) => ({ ...f, party: "all" }))
                  }
                >
                  {t("allParties")}
                </DropdownMenuCheckboxItem>
                {displayParties.map((p: any) => (
                  <DropdownMenuCheckboxItem
                    key={p.id}
                    checked={filters.party === p.id}
                    onCheckedChange={(checked) =>
                      checked && setFilters((f) => ({ ...f, party: p.id }))
                    }
                  >
                    {p.name}
                  </DropdownMenuCheckboxItem>
                ))}
                {hasMoreFilterParties && (
                  <div className="flex justify-center p-2">
                    <Loader2Icon className="h-4 w-4 animate-spin text-muted-foreground" />
                  </div>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>

        <CardContent className="p-0 relative">
          {isPageLoading && (
            <div className="absolute inset-0 bg-background/50 z-10 flex items-center justify-center">
              <Loader2Icon className="h-8 w-8 animate-spin text-primary" />
            </div>
          )}

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("debitNote")}</TableHead>
                  <TableHead>{t("party")}</TableHead>
                  <TableHead>{t("date")}</TableHead>
                  <TableHead>{t("totalAmount")}</TableHead>
                  <TableHead>{t("receivedAmount")}</TableHead>
                  <TableHead>{t("balanceDue")}</TableHead>
                  <TableHead className="text-right pr-6">
                    {tCommon("actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="text-center text-muted-foreground py-20"
                    >
                      <div className="flex flex-col items-center justify-center gap-2">
                        <SearchIcon className="h-10 w-10 opacity-20" />
                        <p>{searchTerm ? tCommon("noResults") : t("noRecords")}</p>
                        {searchTerm && (
                          <Button
                            variant="link"
                            onClick={() => setSearchTerm("")}
                          >
                            {tCommon("clearSearch")}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  transactions.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">
                        {item.returnNumber || "-"}
                      </TableCell>
                      <TableCell>{item.partyName || "-"}</TableCell>
                      <TableCell>{formatReadableDate(item.date)}</TableCell>
                      <TableCell>
                        {formatCurrencyString(item.totalAmount)}
                      </TableCell>
                      <TableCell>
                        {formatCurrencyString(item.receivedAmount)}
                      </TableCell>
                      <TableCell>
                        {formatCurrencyString(item.balanceDue)}
                      </TableCell>
                      <TableCell className="text-right pr-4">
                        <div className="flex items-center justify-end gap-2">
                          {can("purchase", "edit_purchase_return") && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => openEditDialog(item)}
                            >
                              <FilePenIcon className="h-4 w-4" />
                            </Button>
                          )}

                          {can("purchase", "delete_purchase_return") && (
                            <Button
                              size="icon"
                              variant="danger"
                              className="h-8 w-8"
                              onClick={() => {
                                setTransactionToDelete(item);
                                setShowDeleteDialog(true);
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Cards View */}
          <div className="block md:hidden space-y-3">
            {transactions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2">
                <SearchIcon className="h-10 w-10 opacity-20" />
                <p>{searchTerm ? tCommon("noResults") : t("noRecords")}</p>
                {searchTerm && (
                  <Button variant="link" onClick={() => setSearchTerm("")}>
                    {tCommon("clearSearch")}
                  </Button>
                )}
              </div>
            ) : (
              transactions.map((item) => (
                <PurchaseReturnCard
                  key={item.id}
                  transaction={item}
                  onEdit={
                    can("purchase", "edit_purchase_return")
                      ? () => openEditDialog(item)
                      : undefined
                  }
                  onDelete={
                    can("purchase", "delete_purchase_return")
                      ? () => {
                          setTransactionToDelete(item);
                          setShowDeleteDialog(true);
                        }
                      : undefined
                  }
                  t={t}
                  tCommon={tCommon}
                />
              ))
            )}
          </div>
        </CardContent>

        <div className="border-t p-4 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-8 w-full md:w-auto">
            <div className="text-sm text-muted-foreground whitespace-nowrap">
              {tCommon("totalCountLabel", {
                count: allFilteredTransactions.length,
              })}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground whitespace-nowrap">
                {tCommon("rowsPerPage")}
              </span>
              <Select
                value={pageSize.toString()}
                onValueChange={(value) => {
                  setPageSize(parseInt(value));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="h-8 w-[70px]">
                  <SelectValue placeholder={pageSize.toString()} />
                </SelectTrigger>
                <SelectContent>
                  {[10, 25, 50, 100].map((size) => (
                    <SelectItem key={size} value={size.toString()}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {totalPages > 1 && (
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              isLoading={isPageLoading}
            />
          )}
        </div>
      </Card>

      {/* Add Purchase Return Dialog */}
      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent className="w-[95vw] sm:max-w-6xl max-h-[95vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader className="mb-4">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-primary" />
              {t("addPurchaseReturn")}
            </DialogTitle>
          </DialogHeader>
          {renderForm()}
          <DialogFooter className="mt-6 flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => setShowAddDialog(false)}
              disabled={isSaving}
              className="w-full sm:w-auto"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              onClick={handleAdd}
              disabled={isSaving}
              className="w-full sm:w-auto"
            >
              {isSaving ? (
                <Loader2Icon className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {tCommon("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Purchase Return Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="w-[95vw] sm:max-w-6xl max-h-[95vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader className="mb-4">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <FilePenIcon className="h-5 w-5 text-primary" />
              {t("editRecord")}
            </DialogTitle>
          </DialogHeader>
          {renderForm()}
          <DialogFooter className="mt-6 flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => setShowEditDialog(false)}
              disabled={isSaving}
              className="w-full sm:w-auto"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              onClick={handleEdit}
              disabled={isSaving}
              className="w-full sm:w-auto"
            >
              {isSaving ? (
                <Loader2Icon className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {tCommon("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("confirmDelete")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("confirmDeleteMessage", {
              party: transactionToDelete?.partyName ?? "",
            })}
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowDeleteDialog(false)}
              disabled={isDeleting}
            >
              {tCommon("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
            >
              {isDeleting ? tCommon("loading") : tCommon("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ErrorDialog
        open={errorDialog.open}
        onOpenChange={(open) => setErrorDialog((prev) => ({ ...prev, open }))}
        title={errorDialog.title}
        message={errorDialog.message}
        isSuccess={errorDialog.isSuccess}
      />
    </div>
  );
}

// Mobile Card Component for Purchase Return Transaction
function PurchaseReturnCard({
  transaction,
  onEdit,
  onDelete,
  t,
  tCommon,
}: {
  transaction: PurchaseReturnTransaction;
  onEdit?: () => void;
  onDelete?: () => void;
  t: (key: string) => string;
  tCommon: (key: string) => string;
}) {
  const tOrders = useTranslations("orders");

  return (
    <div className="bg-card border rounded-lg p-3.5 shadow-sm">
      <div className="flex justify-between items-center mb-2.5 pb-2 border-b border-zinc-100 dark:border-zinc-800/60">
        <h3 className="font-semibold text-sm sm:text-base text-foreground truncate max-w-[65%]">
          {transaction.partyName || "-"}
        </h3>
        <div className="flex items-center gap-1 shrink-0">
          {onEdit && (
            <Button
              size="icon"
              variant="ghost"
              onClick={onEdit}
              className="h-8 w-8 text-sky-500 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40"
            >
              <FilePenIcon className="w-4 h-4 text-sky-500" />
              <span className="sr-only">{tCommon("edit")}</span>
            </Button>
          )}
          {onDelete && (
            <Button
              size="icon"
              variant="ghost"
              onClick={onDelete}
              className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="w-4 h-4 text-red-500" />
              <span className="sr-only">{tCommon("delete")}</span>
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-2 text-xs sm:text-sm">
        <div className="flex justify-between items-center text-muted-foreground text-xs font-medium">
          <span>{transaction.returnNumber || transaction.id || "-"}</span>
          <span>{formatReadableDate(transaction.date)}</span>
        </div>

        <div className="flex justify-between items-center text-xs">
          <span>
            <span className="text-muted-foreground">
              {tOrders("total") || "Total"}:{" "}
            </span>
            <span className="font-semibold text-foreground">
              Rs. {Math.round(transaction.totalAmount || 0)}
            </span>
          </span>
          <span>
            <span className="text-muted-foreground">
              {t("receivedShort") || "Received"}:{" "}
            </span>
            <span className="font-semibold text-foreground">
              Rs. {Math.round(transaction.receivedAmount || 0)}
            </span>
          </span>
        </div>

        <div className="flex justify-between items-center text-xs">
          <span>
            <span className="text-muted-foreground">
              {tOrders("balance") || "Balance"}:{" "}
            </span>
            <span className="font-semibold text-foreground">
              Rs. {Math.round(transaction.balanceDue || 0)}
            </span>
          </span>
          <span>
            <span className="text-muted-foreground">Method: </span>
            <span className="font-medium text-foreground">
              {transaction.paymentMethodName || "-"}
            </span>
          </span>
        </div>

        {transaction.billNo && (
          <div className="flex justify-between items-center text-xs text-muted-foreground pt-0.5">
            <span>
              {t("billNo")}: {transaction.billNo}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
