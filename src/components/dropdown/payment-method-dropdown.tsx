// components/dropdown/payment-method-dropdown.tsx
"use client";

import React, { useState, useEffect, useCallback, forwardRef } from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PlusCircle, Loader2Icon, SearchIcon, X } from "lucide-react";
import { ErrorDialog } from "@/components/dialogs/error-dialog";
import { cn } from "@/lib/utils";
import { useOfflinePaymentMethods } from "@/lib/hooks/useOfflineData";
import { db } from "@/lib/db/offline-db";
import { SyncEngine } from "@/lib/sync/sync-engine";
import { usePermissions } from "@/hooks/use-permissions";

interface PaymentMethod {
  id: string;
  name: string;
  bankDetails?: string;
  is_default?: boolean | number | string;
  isDefault?: boolean | number | string;
}

interface PaymentMethodDropdownProps {
  value?: string;
  onValueChange: (value: string, method?: PaymentMethod) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  enableSearch?: boolean;
  searchPlaceholder?: string;
  noResultsText?: string;
  addButtonPosition?: "top" | "bottom";
  includeDefaultMethods?: boolean; // include Cash & Cheque
  defaultToCash?: boolean; // auto-select cash/default method if available
  showAddButton?: boolean;
  allowAdd?: boolean;
  customMethods?: PaymentMethod[];
  compact?: boolean;
}

const DEFAULT_METHODS: PaymentMethod[] = [
  { id: "cash", name: "Cash", bankDetails: "", is_default: true },
  { id: "cheque", name: "Cheque", bankDetails: "", is_default: false },
];

export const PaymentMethodDropdown = forwardRef<HTMLButtonElement, PaymentMethodDropdownProps>(
  (
    {
      value,
      onValueChange,
      placeholder = "Select Payment Method",
      disabled = false,
      className = "",
      enableSearch = true,
      searchPlaceholder = "Search payment method...",
      noResultsText = "No payment methods found",
      addButtonPosition = "bottom",
      includeDefaultMethods = false,
      defaultToCash = false,
      showAddButton = true,
      allowAdd,
      customMethods,
      compact = false,
    },
    ref
  ) => {
    const t = useTranslations("configurationPage");
    const tCommon = useTranslations("common");
    const tBank = useTranslations("bankAccounts");
    const { can } = usePermissions();
    const canCreate = can("payment_methods", "create");
    const canShowAdd = (allowAdd ?? showAddButton) ?? true;

    const [searchTerm, setSearchTerm] = useState("");
    const searchInputRef = React.useRef<HTMLInputElement>(null);
    const [isOpen, setIsOpen] = useState(false);

    React.useEffect(() => {
      if (isOpen) {
        const isTouch =
          typeof window !== "undefined" &&
          (window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window);
        if (!isTouch) {
          const timer = setTimeout(() => {
            searchInputRef.current?.focus();
          }, 30);
          return () => clearTimeout(timer);
        }
      }
    }, [isOpen]);

    const [showAddDialog, setShowAddDialog] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [bankName, setBankName] = useState("");
    const [bankDetails, setBankDetails] = useState("");
    const [openingBalance, setOpeningBalance] = useState("");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [errorDialog, setErrorDialog] = useState<{
      open: boolean;
      title?: string;
      message: string;
      isSuccess?: boolean;
    }>({ open: false, message: "" });

    const rawOfflineMethods = useOfflinePaymentMethods();
    
    const methods = React.useMemo(() => {
      const offlineMethods = rawOfflineMethods || [];
      let allMethods = includeDefaultMethods ? [...DEFAULT_METHODS] : [];

      if (customMethods && customMethods.length > 0) {
        for (const cm of customMethods) {
          if (!allMethods.some(ex => String(ex.id) === String(cm.id))) {
            allMethods.push({
              ...cm,
              id: String(cm.id),
              name: String(cm.name || ""),
            });
          }
        }
      }
      
      const apiMethods = offlineMethods.map((item: any) => ({
        id: String(item.id || item._id || ""),
        name: String(item.bankName || item.name || item.bank_name || ""),
        bankDetails: item.bankDetails || item.bank_details || "",
        is_default: Boolean(
          item.is_default === true ||
          item.is_default === 1 ||
          String(item.is_default).toLowerCase() === "true" ||
          item.isDefault === true
        ),
      }));

      for (const m of apiMethods) {
        if (!allMethods.some(ex => String(ex.id) === String(m.id))) {
          allMethods.push(m);
        }
      }
      return allMethods;
    }, [rawOfflineMethods, includeDefaultMethods, customMethods]);

    const filteredMethods = React.useMemo(() => {
      if (!searchTerm.trim()) return methods;
      const term = searchTerm.toLowerCase();
      return methods.filter(
        (m) =>
          m.name?.toLowerCase().includes(term) ||
          m.bankDetails?.toLowerCase().includes(term)
      );
    }, [methods, searchTerm]);

    // Resolved value that actually exists in methods, or undefined so placeholder displays
    const resolvedValue = React.useMemo(() => {
      if (!value) return undefined;
      const strVal = String(value).trim().toLowerCase();

      // 1. Direct ID match
      const foundById = methods.find(m => String(m.id) === String(value) || String(m.id).toLowerCase() === strVal);
      if (foundById) return String(foundById.id);

      // 2. Name match (case-insensitive)
      const foundByName = methods.find(m => m.name && m.name.toLowerCase() === strVal);
      if (foundByName) return String(foundByName.id);

      // 3. Fallback for 'cash'
      if (strVal === 'cash' || strVal.includes('cash')) {
        const cashMethod = methods.find(m => m.is_default || m.name?.toLowerCase().includes('cash') || String(m.id) === 'cash');
        if (cashMethod) return String(cashMethod.id);
      }

      return undefined;
    }, [value, methods]);

    const selectedMethod = React.useMemo(() => {
      if (!resolvedValue) return undefined;
      return methods.find(m => String(m.id) === String(resolvedValue));
    }, [resolvedValue, methods]);

    // Auto-select default payment method (is_default)
    React.useEffect(() => {
      if (defaultToCash && !value && methods.length > 0) {
        const defaultMethod =
          methods.find(
            (m: any) =>
              m.is_default === true ||
              m.is_default === 1 ||
              String(m.is_default).toLowerCase() === "true" ||
              m.isDefault === true
          ) ||
          methods.find((m) => m.id === "cash") ||
          methods[0];

        if (defaultMethod) {
          onValueChange(defaultMethod.id, defaultMethod);
        }
      }
    }, [methods, value, defaultToCash, onValueChange]);

    React.useEffect(() => {
      const handleLocalIdReplaced = (e: any) => {
        const { collection, oldId, newId } = e.detail;
        if (collection === "payment_methods" && value === oldId) {
          // If the currently selected method got replaced, update the value
          const newMethod = methods.find(m => m.id === newId) || { id: newId, name: "" };
          onValueChange(newId, newMethod as PaymentMethod);
        }
      };

      window.addEventListener("localIdReplaced", handleLocalIdReplaced);
      return () => window.removeEventListener("localIdReplaced", handleLocalIdReplaced);
    }, [value, methods, onValueChange]);

    const resetForm = () => {
      setBankName("");
      setBankDetails("");
      setOpeningBalance("");
      setEditingId(null);
    };

    const handleAddMethod = async () => {
      if (!canCreate && !editingId) return;
      const name = bankName.trim();
      if (!name) {
        setErrorDialog({
          open: true,
          title: tCommon("error"),
          message: t("paymentMethodBankNameRequired"),
        });
        return;
      }

      setIsSaving(true);
      try {
        const payload = {
          bankName: name,
          bankDetails: bankDetails.trim(),
          openingBalance: parseFloat(openingBalance) || 0,
        };

        const methodId = editingId || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `temp_${Date.now()}`);
        
        const localMethod = {
          id: methodId,
          ...payload
        };

        if (editingId) {
          await db.payment_methods.put(localMethod);
          await SyncEngine.queueOperation("payment_methods", "PUT", `/api/configuration/payment-method/${editingId}`, payload);
        } else {
          // Check for local duplicate
          const existing = methods.find(m => m.name.toLowerCase() === name.toLowerCase());
          if (existing) {
            throw new Error(t("paymentMethodBankNameDuplicate"));
          }

          await db.payment_methods.add(localMethod);
          await SyncEngine.queueOperation("payment_methods", "POST", "/api/configuration/payment-method", payload, methodId);
        }

        // Auto-select newly added/edited method
        const newMethod = { id: methodId, name: payload.bankName, bankDetails: payload.bankDetails };
        onValueChange(methodId, newMethod);

        setShowAddDialog(false);
        resetForm();
        setErrorDialog({
          open: true,
          title: tCommon("success"),
          message: editingId ? t("paymentMethodUpdated") : t("paymentMethodSaved"),
          isSuccess: true,
        });
      } catch (err) {
        setErrorDialog({
          open: true,
          title: tCommon("error"),
          message: err instanceof Error ? err.message : "Failed to save",
        });
      } finally {
        setIsSaving(false);
      }
    };

    const handleValueChange = (newValue: string) => {
      const selected = methods.find((m) => String(m.id) === String(newValue));
      onValueChange(newValue, selected);
      setIsOpen(false);
      setSearchTerm("");
    };

    const handleOpenChange = (open: boolean) => {
      setIsOpen(open);
      if (!open) setSearchTerm("");
    };

    const openAddDialog = () => {
      if (!canCreate) return;
      resetForm();
      setShowAddDialog(true);
      setIsOpen(false);
    };

    // Add Button UI
    const AddButton = () => (
      <div
        className="border-t mt-0 pt-1 sticky bottom-0 bg-popover"
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          type="button"
          variant="ghost"
          className="flex w-full items-center gap-2 px-2 py-2 rounded-none hover:bg-accent"
          onClick={openAddDialog}
        >
          <PlusCircle className="h-4 w-4" />
          {tCommon("addPaymentMethod") || "Add Payment Method"}
        </Button>
      </div>
    );

    const AddButtonTop = () => (
      <div
        className="sticky top-0 bg-popover z-10 border-b"
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          type="button"
          variant="ghost"
          className="flex w-full items-center gap-2 px-2 py-2 rounded-none hover:bg-accent"
          onClick={openAddDialog}
        >
          <PlusCircle className="h-4 w-4" />
          {t("paymentMethodSave") || "Add Payment Method"}
        </Button>
      </div>
    );

    return (
      <>
        <div className="relative">
          <Select
            value={resolvedValue}
            onValueChange={handleValueChange}
            disabled={disabled}
            open={isOpen}
            onOpenChange={handleOpenChange}
          >
            <SelectTrigger
              className={cn(
                compact
                  ? "h-10 min-h-10 max-h-10 sm:h-9 sm:min-h-9 sm:max-h-9 py-0 text-xs text-foreground overflow-hidden [&>span]:line-clamp-none [&>span]:block [&>span]:min-w-0 [&>span]:truncate [&>span]:whitespace-nowrap"
                  : "h-auto min-h-10 sm:min-h-9 whitespace-normal text-sm text-foreground [&>span]:line-clamp-none [&>span]:whitespace-normal [&>span]:overflow-visible [&>span]:min-w-0",
                className,
              )}
              ref={ref}
            >
              <SelectValue placeholder={placeholder}>
                {selectedMethod ? (
                  compact ? (
                    <span className="block min-w-0 truncate whitespace-nowrap text-left text-xs leading-none">
                      <span className="font-medium text-foreground">
                        {selectedMethod.name}
                      </span>
                      {selectedMethod.bankDetails ? (
                        <span className="font-normal text-slate-500">
                          {" · "}
                          {selectedMethod.bankDetails}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <div className="flex min-w-0 flex-col items-start gap-0.5 py-0.5 text-left">
                      <span className="text-sm font-semibold leading-snug text-foreground whitespace-normal break-words">
                        {selectedMethod.name}
                      </span>
                      {selectedMethod.bankDetails ? (
                        <span className="max-w-full text-sm font-normal leading-snug text-slate-600 whitespace-normal break-words">
                          {selectedMethod.bankDetails}
                        </span>
                      ) : null}
                    </div>
                  )
                ) : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="min-w-[280px] max-w-[90vw] p-0">
              {canCreate && canShowAdd && addButtonPosition === "top" && <AddButtonTop />}

              {enableSearch && (
                <div className="sticky top-0 bg-popover z-10 border-b p-2">
                  <div className="relative">
                    <SearchIcon className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input
                      ref={searchInputRef}
                      type="text"
                      placeholder={searchPlaceholder}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Escape") e.stopPropagation();
                      }}
                      onKeyDownCapture={(e) => {
                        if (e.key !== "Escape") e.stopPropagation();
                      }}
                      onKeyUpCapture={(e) => {
                        if (e.key !== "Escape") e.stopPropagation();
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="pl-8 pr-8 h-8 text-sm"
                      onClick={(e) => e.stopPropagation()}
                    />
                    {searchTerm && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSearchTerm("");
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2"
                      >
                        <X className="w-4 h-4 text-muted-foreground hover:text-foreground" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="max-h-[300px] overflow-y-auto">
                {filteredMethods.length === 0 && (
                  <div className="px-2 py-4 text-sm text-muted-foreground text-center">
                    {searchTerm ? noResultsText : "No payment methods available"}
                  </div>
                )}
                {filteredMethods.map((method) => (
                  <SelectItem
                    key={String(method.id)}
                    value={String(method.id)}
                    className="items-center py-1.5 text-foreground focus:bg-sky-50 focus:text-foreground data-[highlighted]:bg-sky-50 data-[highlighted]:text-foreground"
                  >
                    <span className="block min-w-0 max-w-full truncate whitespace-nowrap text-left text-sm leading-none">
                      <span className="font-medium text-foreground">
                        {method.name}
                      </span>
                      {method.bankDetails ? (
                        <span className="font-normal text-slate-500">
                          {" · "}
                          {method.bankDetails}
                        </span>
                      ) : null}
                    </span>
                  </SelectItem>
                ))}
              </div>

              {canCreate && canShowAdd && addButtonPosition === "bottom" && <AddButton />}
            </SelectContent>
          </Select>
        </div>

        {/* Add/Edit Payment Method Modal */}
        {(canCreate || editingId) && (
          <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {editingId ? tCommon("edit") : t("paymentMethodSave")}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="bank-name" className="required">
                    {t("paymentMethodBankName")} <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="bank-name"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder={t("paymentMethodBankNamePlaceholder")}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bank-details">{t("paymentMethodBankDetails")}</Label>
                  <Textarea
                    id="bank-details"
                    value={bankDetails}
                    onChange={(e) => setBankDetails(e.target.value)}
                    placeholder={t("paymentMethodBankDetailsPlaceholder")}
                    rows={4}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="opening-balance">{tBank("openingBalance")}</Label>
                  <NumericInput
                    id="opening-balance"
                    min="0"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    placeholder="0.00"
                    step="0.01"
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setShowAddDialog(false)}>
                  {tCommon("cancel")}
                </Button>
                <Button onClick={handleAddMethod} disabled={isSaving || !bankName.trim()}>
                  {isSaving ? tCommon("loading") : tCommon("addPaymentMethod")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}

        <ErrorDialog
          open={errorDialog.open}
          onOpenChange={(open) => setErrorDialog((prev) => ({ ...prev, open }))}
          title={errorDialog.title}
          message={errorDialog.message}
          isSuccess={errorDialog.isSuccess}
        />
      </>
    );
  }
);

PaymentMethodDropdown.displayName = "PaymentMethodDropdown";