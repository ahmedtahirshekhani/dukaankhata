"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useOfflineExpenses,
  useOfflinePaymentMethodsWithBalance,
} from "@/lib/hooks/useOfflineData";
import { db } from "@/lib/db/offline-db";
import { SyncEngine } from "@/lib/sync/sync-engine";
import { usePermissions } from "@/hooks/use-permissions";
import {
  PlusCircle,
  Edit,
  Eye,
  FilterIcon,
  Calendar,
  Receipt,
  FileText,
  Loader2,
  CreditCard,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { NumericInput } from "@/components/ui/numeric-input";
import { ErrorDialog } from "@/components/dialogs/error-dialog";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { TableRowActions } from "@/components/ui/table-row-actions";
import { DatePicker } from "@/components/ui/date-picker";
import { formatReadableDate, getTodayHTMLDate, parseSafeDate, toHTMLDateString, toSafeISOString } from "@/lib/date-utils";
import { PageHeader } from "@/components/layout/page-header";
import { ExpenseCategorySelector, DEFAULT_EXPENSE_CATEGORIES } from "@/components/selectors/expense-category-selector";
import { PaymentMethodDropdown } from "@/components/dropdown/payment-method-dropdown";
import { cn, formatCurrency, formatNumber } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

type ExpenseRow = {
  id: string;
  expenseNumber: string;
  date: string;
  category: string;
  itemName: string;
  qty: number;
  rate: number;
  amount: number;
  paymentMethodId?: string;
  paymentMethodName?: string;
  sourceType?: string;
  source_type?: string;
  isStockAdjustment?: boolean;
  created_at?: string;
};

function isStockAdjustmentExpense(exp: ExpenseRow | null | undefined): boolean {
  if (!exp) return false;
  return Boolean(
    exp.isStockAdjustment ||
    exp.sourceType === "stock_adjustment" ||
    exp.source_type === "stock_adjustment" ||
    String(exp.category || "").trim().toLowerCase() === "stock adjustment" ||
    String(exp.id || "").startsWith("exp_adj_")
  );
}

function generateExpenseNumber() {
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1000);
  return `EXP-${timestamp}-${random}`;
}

const generateObjectId = () => {
  const timestamp = Math.floor(new Date().getTime() / 1000).toString(16);
  const randomString = Math.random().toString(16).substring(2).padEnd(16, "0");
  return timestamp + randomString;
};

function parseNumericInput(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function ExpensesPage() {
  const locale = useLocale();
  const t = useTranslations("expenses");
  const tCommon = useTranslations("common");
  const { can } = usePermissions();

  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterPaymentMethod, setFilterPaymentMethod] = useState("all");
  const offlineExpenses = useOfflineExpenses(searchQuery);
  const rawOfflinePaymentMethods = useOfflinePaymentMethodsWithBalance();
  const isLoading = offlineExpenses === undefined;
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const paymentMethods = useMemo(() => {
    const list = (rawOfflinePaymentMethods || [])
      .map((item: any) => ({
        id: String(item.id || item._id || ""),
        name: String(item.bankName || item.name || item.bank_name || ""),
        bankDetails: item.bankDetails || item.bank_details,
        currentBalance:
          typeof item.currentBalance === "number" ? item.currentBalance : 0,
        is_default: Boolean(item.is_default),
      }))
      .filter((item) => item.id && item.name);

    const hasCash = list.some(
      (m) =>
        m.id.toLowerCase() === "cash" ||
        m.name.toLowerCase().includes("cash") ||
        m.is_default,
    );
    if (!hasCash) {
      list.unshift({
        id: "cash",
        name: "Cash in Hand",
        bankDetails: undefined,
        currentBalance: 0,
        is_default: true,
      });
    }
    return list;
  }, [rawOfflinePaymentMethods]);

  const defaultCashMethod = useMemo(() => {
    return (
      paymentMethods.find(
        (m) =>
          m.is_default ||
          m.id.toLowerCase() === "cash" ||
          m.name.toLowerCase().includes("cash"),
      ) || paymentMethods[0]
    );
  }, [paymentMethods]);

  // Dynamic user categories
  const [customCategories, setCustomCategories] = useState<string[]>([]);

  const userCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_EXPENSE_CATEGORIES);
    if (offlineExpenses) {
      offlineExpenses.forEach((exp) => {
        if (exp.category?.trim()) set.add(exp.category.trim());
      });
    }
    customCategories.forEach((cat) => set.add(cat.trim()));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [offlineExpenses, customCategories]);

  // Modal States
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRow | null>(null);

  const [showViewModal, setShowViewModal] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<ExpenseRow | null>(null);

  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<ExpenseRow | null>(null);

  // Form State
  const [formExpenseNumber, setFormExpenseNumber] = useState("");
  const [formDate, setFormDate] = useState(() => getTodayHTMLDate());
  const [formCategory, setFormCategory] = useState("");
  const [formItemName, setFormItemName] = useState("");
  const [formQty, setFormQty] = useState("1");
  const [formRate, setFormRate] = useState("");
  const [formPaymentMethodId, setFormPaymentMethodId] = useState("");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [errorDialog, setErrorDialog] = useState<{
    open: boolean;
    message: string;
    title?: string;
    isSuccess?: boolean;
  }>({ open: false, message: "" });

  const calculatedAmount = useMemo(() => {
    const q = parseNumericInput(formQty);
    const r = parseNumericInput(formRate);
    return Number((q * r).toFixed(2));
  }, [formQty, formRate]);

  const selectedMethodBalance = useMemo(() => {
    if (!formPaymentMethodId) return null;
    const isTargetCash =
      formPaymentMethodId.toLowerCase() === "cash" ||
      (defaultCashMethod && formPaymentMethodId === defaultCashMethod.id);

    const found =
      paymentMethods.find((p) => p.id === formPaymentMethodId) ||
      (isTargetCash ? defaultCashMethod : undefined);

    let bal = found ? Number(found.currentBalance) || 0 : 0;

    if (editingExpense && !isStockAdjustmentExpense(editingExpense)) {
      const prevPmId = String(editingExpense.paymentMethodId || "cash");
      const isPrevCash =
        prevPmId.toLowerCase() === "cash" ||
        (defaultCashMethod && prevPmId === defaultCashMethod.id);
      if (prevPmId === formPaymentMethodId || (isTargetCash && isPrevCash)) {
        bal += Number(editingExpense.amount) || 0;
      }
    }
    return Math.round(bal * 100) / 100;
  }, [formPaymentMethodId, paymentMethods, defaultCashMethod, editingExpense]);

  const defaultCashId = defaultCashMethod?.id || "cash";

  const { expenses, totalCount } = useMemo(() => {
    let filtered = offlineExpenses ? [...offlineExpenses] : [];
    if (filterCategory !== "all") {
      filtered = filtered.filter(
        (expense) => expense.category === filterCategory,
      );
    }
    if (filterPaymentMethod !== "all") {
      const isFilterCash =
        filterPaymentMethod.toLowerCase() === "cash" ||
        filterPaymentMethod === defaultCashId;
      filtered = filtered.filter((expense) => {
        if (isStockAdjustmentExpense(expense)) return false;
        const pmId = String(expense.paymentMethodId || "cash");
        if (pmId === filterPaymentMethod) return true;
        if (
          isFilterCash &&
          (pmId.toLowerCase() === "cash" || pmId === defaultCashId)
        ) {
          return true;
        }
        return false;
      });
    }

    filtered.sort((a: any, b: any) => {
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

    const startIndex = (page - 1) * pageSize;
    return {
      expenses: filtered.slice(startIndex, startIndex + pageSize),
      totalCount: filtered.length,
    };
  }, [offlineExpenses, page, pageSize, filterCategory, filterPaymentMethod, defaultCashId]);

  const openAddModal = () => {
    setEditingExpense(null);
    setFormExpenseNumber(generateExpenseNumber());
    setFormDate(getTodayHTMLDate());
    setFormCategory("");
    setFormItemName("");
    setFormQty("1");
    setFormRate("");
    setFormPaymentMethodId(defaultCashMethod?.id || "cash");
    setShowFormModal(true);
  };

  const openEditModal = (expense: ExpenseRow) => {
    if (isStockAdjustmentExpense(expense)) {
      toast.error(t("cannotEditStockAdjustment"));
      return;
    }
    setEditingExpense(expense);
    setFormExpenseNumber(expense.expenseNumber || "");
    setFormDate(toHTMLDateString(expense.date) || getTodayHTMLDate());
    setFormCategory(expense.category || "");
    setFormItemName(expense.itemName || "");
    setFormQty((expense.qty || 1).toString());
    setFormRate((expense.rate || 0).toString());
    const rawPmId = String(expense.paymentMethodId || "");
    const matchedMethod =
      paymentMethods.find((m) => m.id === rawPmId) ||
      (rawPmId.toLowerCase() === "cash" || !rawPmId ? defaultCashMethod : undefined);
    setFormPaymentMethodId(matchedMethod?.id || rawPmId || defaultCashMethod?.id || "cash");
    setShowFormModal(true);
  };

  const openViewModal = (expense: ExpenseRow) => {
    setViewingExpense(expense);
    setShowViewModal(true);
  };

  const handleAddCategory = (newCat: string) => {
    if (!newCat.trim()) return;
    setCustomCategories((prev) => Array.from(new Set([...prev, newCat.trim()])));
    setFormCategory(newCat.trim());
  };

  const handleSaveForm = async () => {
    if (!formExpenseNumber.trim() || !formDate) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("numberDateRequired"),
      });
      return;
    }

    const qty = parseNumericInput(formQty);
    const rate = parseNumericInput(formRate);

    if (!formCategory.trim() || !formItemName.trim() || qty <= 0 || rate < 0 || qty * rate <= 0) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("lineValidationError"),
      });
      return;
    }

    if (!formPaymentMethodId) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("paymentMethodRequired"),
      });
      return;
    }

    const finalAmount = Number((qty * rate).toFixed(2));
    if (selectedMethodBalance !== null && finalAmount > selectedMethodBalance) {
      setErrorDialog({
        open: true,
        title: t("validationError"),
        message: t("insufficientBalance", {
          available: selectedMethodBalance.toLocaleString("en-PK", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
          required: finalAmount.toLocaleString("en-PK", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
        }),
      });
      return;
    }

    const selectedPm = paymentMethods.find((p) => p.id === formPaymentMethodId);
    const resolvedPmName =
      selectedPm?.name ||
      (formPaymentMethodId.toLowerCase() === "cheque" ? "Cheque" : "Cash in Hand");

    setIsSaving(true);
    try {
      if (editingExpense) {
        if (isStockAdjustmentExpense(editingExpense)) {
          toast.error(t("cannotEditStockAdjustment"));
          setShowFormModal(false);
          setEditingExpense(null);
          return;
        }
        // Edit Mode
        const safeDateISO = toSafeISOString(formDate);
        const updatedExpense = {
          ...editingExpense,
          expenseNumber: formExpenseNumber.trim(),
          expense_number: formExpenseNumber.trim(),
          date: safeDateISO,
          category: formCategory.trim(),
          itemName: formItemName.trim(),
          item_name: formItemName.trim(),
          qty,
          rate,
          amount: finalAmount,
          paymentMethodId: formPaymentMethodId,
          payment_method_id: formPaymentMethodId,
          paymentMethodName: resolvedPmName,
          payment_method_name: resolvedPmName,
          updated_at: new Date().toISOString(),
        };

        await db.expenses.put(updatedExpense);

        await SyncEngine.queueOperation(
          "expenses",
          "PUT",
          `/api/expenses/${editingExpense.id}`,
          {
            expenseNumber: updatedExpense.expenseNumber,
            date: updatedExpense.date,
            category: updatedExpense.category,
            itemName: updatedExpense.itemName,
            qty: updatedExpense.qty,
            rate: updatedExpense.rate,
            paymentMethodId: formPaymentMethodId,
            payment_method_id: formPaymentMethodId,
            paymentMethodName: resolvedPmName,
            payment_method_name: resolvedPmName,
          },
        );

        setShowFormModal(false);
        setEditingExpense(null);
        setErrorDialog({
          open: true,
          title: tCommon("success"),
          message: t("updatedSuccess"),
          isSuccess: true,
        });
      } else {
        // Add Mode
        const newId = generateObjectId();
        const payloadItem = {
          id: newId,
          qty,
          rate,
          category: formCategory.trim(),
          itemName: formItemName.trim(),
          amount: finalAmount,
          paymentMethodId: formPaymentMethodId,
          payment_method_id: formPaymentMethodId,
          paymentMethodName: resolvedPmName,
          payment_method_name: resolvedPmName,
        };

        const safeDateISO = toSafeISOString(formDate);
        const payload = {
          expenseNumber: formExpenseNumber.trim(),
          date: safeDateISO,
          paymentMethodId: formPaymentMethodId,
          payment_method_id: formPaymentMethodId,
          paymentMethodName: resolvedPmName,
          payment_method_name: resolvedPmName,
          items: [payloadItem],
        };

        const nowIso = new Date().toISOString();
        const expenseDoc = {
          id: payloadItem.id,
          expenseNumber: payload.expenseNumber,
          expense_number: payload.expenseNumber,
          date: safeDateISO,
          category: payloadItem.category,
          itemName: payloadItem.itemName,
          item_name: payloadItem.itemName,
          qty: payloadItem.qty,
          rate: payloadItem.rate,
          amount: payloadItem.amount,
          paymentMethodId: formPaymentMethodId,
          payment_method_id: formPaymentMethodId,
          paymentMethodName: resolvedPmName,
          payment_method_name: resolvedPmName,
          created_at: nowIso,
          updated_at: nowIso,
        };

        await db.expenses.put(expenseDoc);

        await SyncEngine.queueOperation(
          "expenses",
          "POST",
          `/api/expenses`,
          payload,
        );

        setShowFormModal(false);
        setPage(1);
        setErrorDialog({
          open: true,
          title: tCommon("success"),
          message: t("createdSuccess"),
          isSuccess: true,
        });
      }
    } catch (err) {
      setErrorDialog({
        open: true,
        title: tCommon("error"),
        message: err instanceof Error ? err.message : t("failedToSave"),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const requestDeleteExpense = (expense: ExpenseRow) => {
    if (isStockAdjustmentExpense(expense)) {
      toast.error(t("cannotDeleteStockAdjustment"));
      return;
    }
    setExpenseToDelete(expense);
    setShowDeleteDialog(true);
  };

  const handleDeleteExpense = async () => {
    if (!expenseToDelete) return;

    setIsDeleting(true);
    try {
      await db.expenses.delete(expenseToDelete.id);

      await SyncEngine.queueOperation(
        "expenses",
        "DELETE",
        `/api/expenses/${expenseToDelete.id}`,
        null,
      );

      setShowDeleteDialog(false);
      setExpenseToDelete(null);
      setErrorDialog({
        open: true,
        title: tCommon("success"),
        message: t("deletedSuccess"),
        isSuccess: true,
      });
    } catch (err) {
      setErrorDialog({
        open: true,
        title: tCommon("error"),
        message: err instanceof Error ? err.message : t("deleteExpense"),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Define Columns for DataTable
  const columns = useMemo<ColumnDef<ExpenseRow>[]>(() => [
    {
      id: "expenseNumber",
      header: <span className="text-black dark:text-white font-semibold">{t("expenseNumber") || "Expense No"}</span>,
      cell: (row) => (
        <span className="font-mono text-xs font-semibold text-black dark:text-white">
          {row.expenseNumber}
        </span>
      ),
    },
    {
      id: "date",
      header: <span className="text-black dark:text-white font-semibold">{t("date") || "Date"}</span>,
      cell: (row) => (
        <span className="text-xs font-medium text-black dark:text-white whitespace-nowrap">
          {formatReadableDate(row.date)}
        </span>
      ),
    },
    {
      id: "category",
      header: <span className="text-black dark:text-white font-semibold">{t("category") || "Category"}</span>,
      cell: (row) => (
        <Badge variant="outline" className="font-medium text-xs text-black dark:text-white border-zinc-300 dark:border-zinc-700 bg-zinc-100/80 dark:bg-zinc-800/80">
          {row.category || "-"}
        </Badge>
      ),
    },
    {
      id: "paymentMethod",
      header: <span className="text-black dark:text-white font-semibold">{t("paymentMethod") || "Payment Method"}</span>,
      cell: (row) => {
        if (isStockAdjustmentExpense(row)) {
          return (
            <Badge variant="outline" className="font-medium text-[11px] text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10">
              {t("nonCash") || "Non-Cash"}
            </Badge>
          );
        }
        return (
          <Badge variant="outline" className="font-medium text-xs text-black dark:text-white border-zinc-300 dark:border-zinc-700 bg-background">
            {row.paymentMethodName || "Cash in Hand"}
          </Badge>
        );
      },
    },
    {
      id: "itemName",
      header: <span className="text-black dark:text-white font-semibold">{t("itemName") || "Item Name"}</span>,
      cell: (row) => (
        <span className="font-medium text-xs text-black dark:text-white">
          {row.itemName || "-"}
        </span>
      ),
    },
    {
      id: "qty",
      header: <span className="text-black dark:text-white font-semibold">{t("qty") || "Qty"}</span>,
      className: "text-right",
      cell: (row) => (
        <span className="text-xs font-medium text-black dark:text-white">
          {formatNumber(row.qty)}
        </span>
      ),
    },
    {
      id: "rate",
      header: <span className="text-black dark:text-white font-semibold">{t("rate") || "Rate"}</span>,
      className: "text-right",
      cell: (row) => (
        <span className="text-xs font-medium text-black dark:text-white">
          {formatCurrency(row.rate)}
        </span>
      ),
    },
    {
      id: "amount",
      header: <span className="text-black dark:text-white font-semibold">{t("amount") || "Amount"}</span>,
      className: "text-right",
      cell: (row) => (
        <span className="text-xs font-semibold text-black dark:text-white">
          {formatCurrency(row.amount)}
        </span>
      ),
    },
    {
      id: "actions",
      header: <div className="text-right pr-2 text-black dark:text-white font-semibold">{tCommon("actions") || "Actions"}</div>,
      className: "text-right pr-4",
      cell: (row) => {
        return (
          <TableRowActions
            align="right"
            canEdit={can("expenses", "edit")}
            canDelete={can("expenses", "delete")}
            onEdit={() => openEditModal(row)}
            onDelete={() => requestDeleteExpense(row)}
            extraActions={[
              {
                label: t("viewExpense") || tCommon("view") || "View",
                icon: <Eye className="w-4 h-4" />,
                onClick: () => openViewModal(row),
              },
            ]}
          />
        );
      },
    },
  ], [t, tCommon, can, paymentMethods, defaultCashMethod]);

  // Toolbar action with category & payment method filter dropdown
  const toolbarActions = useMemo(() => {
    const activeCount =
      (filterCategory !== "all" ? 1 : 0) +
      (filterPaymentMethod !== "all" ? 1 : 0);

    return (
      <div className="flex items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-10 px-3 text-xs shrink-0"
            >
              <FilterIcon className="h-3.5 w-3.5 text-muted-foreground" />
              <span>
                {activeCount === 0
                  ? tCommon("filter") || "Filter"
                  : `${tCommon("filter") || "Filter"} (${activeCount})`}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-60 max-h-96 overflow-y-auto"
          >
            <DropdownMenuLabel>
              {t("filterByCategory") || "Filter by Category"}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={filterCategory === "all"}
              onCheckedChange={(checked) => {
                if (checked) {
                  setFilterCategory("all");
                  setPage(1);
                }
              }}
            >
              {tCommon("all", { defaultValue: "All" })}
            </DropdownMenuCheckboxItem>
            {userCategories.map((cat) => (
              <DropdownMenuCheckboxItem
                key={cat}
                checked={filterCategory === cat}
                onCheckedChange={(checked) => {
                  if (checked) {
                    setFilterCategory(cat);
                    setPage(1);
                  }
                }}
              >
                {cat}
              </DropdownMenuCheckboxItem>
            ))}

            <DropdownMenuSeparator />
            <DropdownMenuLabel>
              {t("filterByPaymentMethod") || "Filter by Payment Method"}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={filterPaymentMethod === "all"}
              onCheckedChange={(checked) => {
                if (checked) {
                  setFilterPaymentMethod("all");
                  setPage(1);
                }
              }}
            >
              {t("allPaymentMethods") || "All Payment Methods"}
            </DropdownMenuCheckboxItem>
            {paymentMethods.map((pm) => (
              <DropdownMenuCheckboxItem
                key={pm.id}
                checked={filterPaymentMethod === pm.id}
                onCheckedChange={(checked) => {
                  if (checked) {
                    setFilterPaymentMethod(pm.id);
                    setPage(1);
                  }
                }}
              >
                {pm.name}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }, [filterCategory, filterPaymentMethod, userCategories, paymentMethods, t, tCommon]);

  return (
    <div className="flex-1 space-y-4 w-full mx-auto animate-in fade-in duration-300">
      <PageHeader
        title={t("title")}
        description={t("pageDescription")}
        actions={
          <Button
            size="sm"
            onClick={openAddModal}
            className="h-9 text-xs px-3.5 shrink-0 gap-1.5 shadow-sm"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{t("addExpense")}</span>
          </Button>
        }
      />

      <DataTable<ExpenseRow>
        columns={columns}
        data={expenses}
        isLoading={isLoading}
        pageSize={pageSize}
        currentPage={page}
        totalCount={totalCount}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        searchTerm={searchQuery}
        onSearchChange={(term) => {
          setSearchQuery(term);
          setPage(1);
        }}
        searchPlaceholder={
          typeof tCommon("search") === "string" && tCommon("search")
            ? tCommon("search")
            : "Search expenses..."
        }
        emptyMessage={t("noExpenses") || "No expenses found"}
        keyExtractor={(row) => row.id}
        toolbarActions={toolbarActions}
        renderMobileCard={(expense) => (
          <ExpenseCard
            expense={expense}
            onView={() => openViewModal(expense)}
            onEdit={can("expenses", "edit") ? () => openEditModal(expense) : undefined}
            onDelete={can("expenses", "delete") ? () => requestDeleteExpense(expense) : undefined}
            t={t}
            tCommon={tCommon}
          />
        )}
      />

      {/* Unified Add / Edit Expense Dialog */}
      <Dialog
        open={showFormModal}
        onOpenChange={(open) => {
          setShowFormModal(open);
          if (!open) {
            setEditingExpense(null);
          }
        }}
      >
        <DialogContent className="max-w-xl w-[95vw] sm:w-full max-h-[90vh] flex flex-col p-0 gap-0 border rounded-xl shadow-xl overflow-hidden">
          <DialogHeader className="px-4 sm:px-6 py-3.5 sm:py-4 border-b bg-muted/30 shrink-0 text-center sm:text-left">
            <div className="flex items-center justify-center sm:justify-start gap-2.5 w-full">
              <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                <Receipt className="w-5 h-5" />
              </div>
              <div className="text-center sm:text-left">
                <DialogTitle className="text-base sm:text-lg font-semibold text-foreground">
                  {editingExpense ? t("editExpense") : t("addExpense")}
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {editingExpense
                    ? editingExpense.expenseNumber
                    : t("pageDescription")}
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto custom-scrollbar flex-1">
            {/* Row 1: Expense Number & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="modalExpenseNumber" className="text-xs font-medium text-foreground">
                  {t("expenseNumber")}
                </Label>
                <Input
                  id="modalExpenseNumber"
                  value={formExpenseNumber}
                  onChange={(e) => setFormExpenseNumber(e.target.value)}
                  className="h-10 text-xs font-mono bg-background"
                  placeholder="EXP-XXXXX"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="modalExpenseDate" className="text-xs font-medium text-foreground">
                  {t("date")}
                </Label>
                <DatePicker
                  value={formDate}
                  onChange={(val) => setFormDate(val)}
                  className="h-10 text-xs bg-background w-full"
                />
              </div>
            </div>

            {/* Row 2: Category & Item Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <ExpenseCategorySelector
                value={formCategory}
                onChange={setFormCategory}
                categories={userCategories}
                onAddCategory={handleAddCategory}
              />

              <div className="space-y-1.5">
                <Label htmlFor="modalExpenseItem" className="text-xs font-medium text-foreground flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>{t("itemName")}</span>
                </Label>
                <Input
                  id="modalExpenseItem"
                  value={formItemName}
                  onChange={(e) => setFormItemName(e.target.value)}
                  placeholder={t("itemName") || "e.g. Office Stationery, Monthly Rent"}
                  className="h-10 text-xs bg-background"
                />
              </div>
            </div>

            {/* Row 2b: Payment Method */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-foreground flex items-center gap-1">
                <CreditCard className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{t("paymentMethod") || "Payment Method"}</span>
              </Label>
              <PaymentMethodDropdown
                value={formPaymentMethodId}
                onValueChange={(id) => setFormPaymentMethodId(id)}
                placeholder={t("selectPaymentMethod") || "Select payment method"}
                enableSearch={true}
                searchPlaceholder={tCommon("searchPaymentMethods") || "Search payment methods..."}
                addButtonPosition="bottom"
              />
              {selectedMethodBalance !== null && (
                <div className="text-xs flex items-center justify-between pt-1 px-1">
                  <span className="text-muted-foreground">
                    {t("availableBalance") || "Available Balance"}:
                  </span>
                  <span
                    className={cn(
                      "font-mono font-bold",
                      selectedMethodBalance >= calculatedAmount
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400",
                    )}
                  >
                    Rs.{" "}
                    {selectedMethodBalance.toLocaleString("en-PK", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                </div>
              )}
            </div>

            {/* Row 3: Qty, Rate, and Amount */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 p-3.5 sm:p-4 rounded-lg bg-muted/20 border">
              <div className="space-y-1.5 col-span-1">
                <Label className="text-xs font-medium text-foreground">{t("qty")}</Label>
                <NumericInput
                  min="0"
                  value={formQty}
                  onChange={(e) => setFormQty(e.target.value)}
                  className="h-10 text-xs bg-background"
                />
              </div>

              <div className="space-y-1.5 col-span-1">
                <Label className="text-xs font-medium text-foreground">{t("rate")}</Label>
                <NumericInput
                  min="0"
                  value={formRate}
                  onChange={(e) => setFormRate(e.target.value)}
                  placeholder="0.00"
                  className="h-10 text-xs bg-background"
                />
              </div>

              <div className="space-y-1.5 col-span-2 sm:col-span-1">
                <Label className="text-xs font-medium text-foreground">{t("amount")}</Label>
                <div className="h-10 px-3 flex items-center rounded-md border bg-muted/40 text-xs font-semibold text-foreground">
                  {formatCurrency(calculatedAmount)}
                </div>
              </div>
            </div>

            {/* Summary Banner */}
            <div className="flex items-center justify-between p-3 sm:p-3.5 rounded-lg bg-primary/5 border border-primary/15">
              <span className="text-xs font-medium text-muted-foreground">
                {t("total")}
              </span>
              <span className="text-base sm:text-lg font-bold text-primary">
                {formatCurrency(calculatedAmount)}
              </span>
            </div>
          </div>

          <DialogFooter className="px-4 sm:px-6 py-3 sm:py-3.5 border-t bg-muted/20 flex flex-col-reverse sm:flex-row items-center justify-end gap-2 sm:gap-3 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowFormModal(false)}
              disabled={isSaving}
              className="h-9 px-4 text-xs w-full sm:w-auto"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSaveForm}
              disabled={isSaving}
              className="h-9 px-5 text-xs gap-1.5 w-full sm:w-auto"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t("saving")}</span>
                </>
              ) : (
                <span>{editingExpense ? tCommon("save") : t("saveExpense")}</span>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Expense Modal */}
      <Dialog open={showViewModal} onOpenChange={setShowViewModal}>
        <DialogContent className="max-w-md w-[95vw] sm:w-full max-h-[90vh] flex flex-col p-0 gap-0 border rounded-xl shadow-xl overflow-hidden">
          <DialogHeader className="px-4 sm:px-6 py-3.5 sm:py-4 border-b bg-muted/30 shrink-0 text-center sm:text-left">
            <div className="flex items-center justify-center sm:justify-start gap-2.5 w-full">
              <div className="p-2 rounded-lg bg-primary/10 text-primary shrink-0">
                <Receipt className="w-5 h-5" />
              </div>
              <div className="text-center sm:text-left">
                <DialogTitle className="text-base font-semibold text-foreground">
                  {t("expenseDetails")}
                </DialogTitle>
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  {viewingExpense?.expenseNumber}
                </p>
              </div>
            </div>
          </DialogHeader>

          {viewingExpense && (
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto custom-scrollbar flex-1">
              {/* Header Details */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30 border text-xs">
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Calendar className="w-3.5 h-3.5" />
                  <span className="font-medium text-foreground">
                    {formatReadableDate(viewingExpense.date)}
                  </span>
                </div>
                <Badge variant="outline" className="text-xs font-medium px-2.5 py-0.5 text-black dark:text-white border-zinc-300 dark:border-zinc-700 bg-zinc-100/80 dark:bg-zinc-800/80">
                  {viewingExpense.category || "-"}
                </Badge>
              </div>

              {/* Expense Info Card */}
              <div className="p-4 rounded-lg border bg-card space-y-3">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                    {t("itemName")}
                  </span>
                  <h4 className="text-base font-semibold text-foreground">
                    {viewingExpense.itemName || "-"}
                  </h4>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-border/60 text-xs">
                  <div>
                    <span className="text-muted-foreground">{t("qty")}:</span>
                    <p className="font-semibold text-foreground mt-0.5">
                      {formatNumber(viewingExpense.qty)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("rate")}:</span>
                    <p className="font-semibold text-foreground mt-0.5">
                      {formatCurrency(viewingExpense.rate)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">{t("paymentMethod")}:</span>
                    <p className="font-semibold text-foreground mt-0.5 truncate">
                      {isStockAdjustmentExpense(viewingExpense)
                        ? t("nonCash") || "Non-Cash"
                        : viewingExpense.paymentMethodName || "Cash in Hand"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Total Amount Card */}
              <div className="flex items-center justify-between p-3.5 sm:p-4 rounded-lg bg-primary/10 border border-primary/20">
                <span className="text-xs font-medium text-primary">
                  {t("total")} {t("amount")}
                </span>
                <span className="text-lg sm:text-xl font-bold text-primary">
                  {formatCurrency(viewingExpense.amount)}
                </span>
              </div>
            </div>
          )}

          <DialogFooter className="px-4 sm:px-6 py-3 sm:py-3.5 border-t bg-muted/20 flex flex-col-reverse sm:flex-row items-center justify-end gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowViewModal(false)}
              className="h-9 px-4 text-xs w-full sm:w-auto"
            >
              {tCommon("close")}
            </Button>
            {can("expenses", "edit") && viewingExpense && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setShowViewModal(false);
                  openEditModal(viewingExpense);
                }}
                className="h-9 px-4 text-xs gap-1.5 w-full sm:w-auto"
              >
                <Edit className="w-3.5 h-3.5" />
                <span>{t("editExpense")}</span>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Error & Success Dialog */}
      <ErrorDialog
        open={errorDialog.open}
        onOpenChange={(open) => setErrorDialog((prev) => ({ ...prev, open }))}
        title={errorDialog.title}
        message={errorDialog.message}
        isSuccess={errorDialog.isSuccess}
      />

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        open={showDeleteDialog}
        onOpenChange={(open) => {
          setShowDeleteDialog(open);
          if (!open) {
            setExpenseToDelete(null);
          }
        }}
        title={t("deleteExpense")}
        description={
          expenseToDelete
            ? `${expenseToDelete.itemName} • ${expenseToDelete.expenseNumber}`
            : undefined
        }
        confirmLabel={tCommon("delete")}
        onConfirm={handleDeleteExpense}
        variant="destructive"
      />
    </div>
  );
}

// Mobile Card Component for Expense
function ExpenseCard({
  expense,
  onView,
  onEdit,
  onDelete,
  t,
  tCommon,
}: {
  expense: ExpenseRow;
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  t: (key: string) => string;
  tCommon: (key: string) => string;
}) {
  return (
    <div className="bg-card border rounded-lg p-3.5 shadow-sm space-y-3">
      {/* Header Row */}
      <div className="flex justify-between items-start pb-2 border-b border-border/50">
        <div
          className="min-w-0 flex-1 pr-2 cursor-pointer"
          onClick={onView}
        >
          <h3 className="font-semibold text-sm sm:text-base text-black dark:text-white truncate hover:text-primary transition-colors">
            {expense.itemName || "-"}
          </h3>
          <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 mt-0.5 truncate">
            {expense.expenseNumber}
          </p>
        </div>
        <TableRowActions
          canEdit={Boolean(onEdit)}
          canDelete={Boolean(onDelete)}
          onEdit={onEdit}
          onDelete={onDelete}
          extraActions={[
            {
              label: t("viewExpense") || tCommon("view") || "View",
              icon: <Eye className="w-4 h-4" />,
              onClick: onView || (() => {}),
            },
          ]}
        />
      </div>

      <div className="space-y-2 text-xs">
        {/* Row 1: Date on Left & Category on Right */}
        <div className="flex justify-between items-center text-xs">
          <span className="text-black dark:text-white font-medium">
            {formatReadableDate(expense.date)}
          </span>
          <Badge variant="outline" className="text-[11px] font-medium px-2 py-0.5 text-black dark:text-white border-zinc-300 dark:border-zinc-700 bg-zinc-100/80 dark:bg-zinc-800/80">
            {expense.category || "-"}
          </Badge>
        </div>

        {/* Row 2: Rate to Left & Qty to Right */}
        <div className="flex justify-between items-center text-xs">
          <span>
            <span className="text-black dark:text-white font-medium">{t("rate")}: </span>
            <span className="font-semibold text-black dark:text-white">{formatCurrency(expense.rate)}</span>
          </span>
          <span>
            <span className="text-black dark:text-white font-medium">{t("qty")}: </span>
            <span className="font-semibold text-black dark:text-white">{formatNumber(expense.qty)}</span>
          </span>
        </div>

        {/* Row 2b: Payment Method */}
        <div className="flex justify-between items-center text-xs">
          <span className="text-muted-foreground">{t("paymentMethod")}:</span>
          {isStockAdjustmentExpense(expense) ? (
            <Badge variant="outline" className="text-[10px] font-medium text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10">
              {t("nonCash") || "Non-Cash"}
            </Badge>
          ) : (
            <span className="font-medium text-black dark:text-white">
              {expense.paymentMethodName || "Cash in Hand"}
            </span>
          )}
        </div>

        {/* Row 3: Total Amount */}
        <div className="flex justify-between items-center text-xs pt-1.5 border-t border-border/50">
          <span className="text-black dark:text-white font-semibold">{t("amount")}:</span>
          <span className="font-bold text-black dark:text-white text-sm">
            {formatCurrency(expense.amount)}
          </span>
        </div>
      </div>
    </div>
  );
}
