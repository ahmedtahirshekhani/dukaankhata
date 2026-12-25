"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/ui/numeric-input";
import { Button } from "@/components/ui/button";
import Select, { type SingleValue } from "react-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { ErrorDialog } from "./error-dialog";
import { db } from "@/lib/db/offline-db";
import { SyncEngine } from "@/lib/sync/sync-engine";
import { toSafeOpeningISOString } from "@/lib/date-utils";
import { Info, AlertTriangle } from "lucide-react";
import { CategorySelector } from "@/components/selectors/category-selector";
import { BranchSelector } from "@/components/selectors/branch-selector";

import { Product } from "@/types/product";

interface ProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedProduct: Product | null;
  onSuccess: (product: Product, isEdit: boolean) => void;
}

import {
  UNIT_VALUES,
  UNITS_OF_MEASUREMENT,
  type UnitOption,
  getLocalizedUnitOptions,
} from "@/lib/uom";

export { UNIT_VALUES, UNITS_OF_MEASUREMENT, type UnitOption };

const selectStyles = {
  control: (base: any) => ({
    ...base,
    minHeight: "36px",
    fontSize: "14px",
    borderColor: "#d1d5db",
    boxShadow: "none",
    "&:hover": {
      borderColor: "#9ca3af",
    },
  }),
  placeholder: (base: any) => ({
    ...base,
    color: "black",
  }),
  option: (base: any, state: any) => ({
    ...base,
    backgroundColor: state.isSelected
      ? "#111827"
      : state.isFocused
        ? "#f3f4f6"
        : "white",
    color: state.isSelected ? "white" : "black",
    cursor: "pointer",
    fontSize: "14px",
  }),
  menu: (base: any) => ({
    ...base,
    zIndex: 20,
  }),
};

const formatInitialQuantity = (val: number | string | undefined | null) => {
  if (val === undefined || val === null || val === "") return "";
  const num = Number(val);
  if (isNaN(num)) return "";
  if (Number.isInteger(num)) return num.toString();
  return Number(num.toFixed(5)).toString();
};

const formatInitialPrice = (val: number | string | undefined | null) => {
  if (val === undefined || val === null || val === "") return "";
  const num = Number(val);
  if (isNaN(num)) return "";
  if (Number.isInteger(num)) return num.toString();
  return num.toFixed(2);
};

export function ProductDialog({
  open,
  onOpenChange,
  selectedProduct,
  onSuccess,
}: ProductDialogProps) {
  const t = useTranslations("products");
  const sortedUnitOptions = useMemo(() => {
    const options: UnitOption[] = UNIT_VALUES.map((value) => ({
      value,
      label: t(`units.${value}`),
    }));
    return [...options].sort((a, b) => a.label.localeCompare(b.label));
  }, [t]);

  const [itemType, setItemType] = useState<"goods" | "services">("goods");
  const [productName, setProductName] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [productPrice, setProductPrice] = useState<number | string>("");
  const [sellPrice, setSellPrice] = useState<number | string>("");
  const [costPrice, setCostPrice] = useState<number | string>("");
  const [productInStock, setProductInStock] = useState<number | string>("");
  const [damagedQuantity, setDamagedQuantity] = useState<number | string>("");
  const [productCategory, setProductCategory] = useState("");
  const [unitOfMeasurement, setUnitOfMeasurement] = useState("");
  const [branch, setBranch] = useState("");
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const isEditMode = selectedProduct !== null;

  useEffect(() => {
    if (selectedProduct) {
      setItemType((selectedProduct.type as "goods" | "services") || "goods");
      setProductName(selectedProduct.name);
      setProductDescription(selectedProduct.description || "");
      if (selectedProduct.type === "goods") {
        const liveSellPrice = selectedProduct.sell_price !== undefined ? formatInitialPrice(selectedProduct.sell_price) : (selectedProduct.sell_price_str || "");
        const liveCostPrice = selectedProduct.cost_price !== undefined ? formatInitialPrice(selectedProduct.cost_price) : (selectedProduct.cost_price_str || "");
        const liveQuantity = (selectedProduct.quantity ?? selectedProduct.in_stock) !== undefined
          ? formatInitialQuantity(selectedProduct.quantity ?? selectedProduct.in_stock)
          : (selectedProduct.quantity_str || "");
        const liveDamagedQty = selectedProduct.damaged_quantity !== undefined
          ? formatInitialQuantity(selectedProduct.damaged_quantity)
          : (selectedProduct.damaged_quantity_str || "");

        setSellPrice(liveSellPrice);
        setCostPrice(liveCostPrice);
        setProductInStock(liveQuantity);
        setDamagedQuantity(liveDamagedQty);
        setUnitOfMeasurement(selectedProduct.unit_of_measurement || "");
        setBranch(selectedProduct.branch || "");
      } else {
        const liveSellPrice = selectedProduct.sell_price !== undefined ? formatInitialPrice(selectedProduct.sell_price) : (selectedProduct.sell_price_str || "");
        setSellPrice(liveSellPrice);
      }
      setProductCategory(selectedProduct.category || "");
    } else {
      resetForm();
    }
  }, [selectedProduct, open]);

  const resetForm = () => {
    setItemType("goods");
    setProductName("");
    setProductDescription("");
    setProductPrice("");
    setSellPrice("");
    setCostPrice("");
    setProductInStock("");
    setDamagedQuantity("");
    setProductCategory("");
    setUnitOfMeasurement("");
    setBranch("");
    setValidationError(null);
  };

  const handleAddProduct = useCallback(async () => {
    if (
      itemType === "goods" &&
      productInStock !== "" &&
      Number(productInStock) > 0 &&
      (costPrice === "" || Number(costPrice) <= 0)
    ) {
      setValidationError(t("openingStockRequiresCostPrice"));
      return;
    }

    try {
      setLoading(true);
      setValidationError(null);
      const newProduct = {
        type: itemType,
        name: productName,
        description: productDescription,
        category: productCategory,
        ...(itemType === "goods" && {
          sell_price: sellPrice === "" ? 0 : Number(sellPrice),
          sell_price_str: sellPrice === "" ? "" : String(sellPrice),
          cost_price: costPrice === "" ? 0 : Number(costPrice),
          cost_price_str: costPrice === "" ? "" : String(costPrice),
          quantity: productInStock === "" ? 0 : Number(productInStock),
          quantity_str: productInStock === "" ? "" : String(productInStock),
          initial_quantity: productInStock === "" ? 0 : Number(productInStock),
          initial_cost: costPrice === "" ? 0 : Number(costPrice),
          damaged_quantity: damagedQuantity === "" ? 0 : Number(damagedQuantity),
          damaged_quantity_str: damagedQuantity === "" ? "" : String(damagedQuantity),
          unit_of_measurement: unitOfMeasurement,
          branch: branch,
        }),
        ...(itemType === "services" && {
          sell_price: sellPrice === "" ? 0 : Number(sellPrice),
          sell_price_str: sellPrice === "" ? "" : String(sellPrice),
        }),
        created_at: toSafeOpeningISOString(),
      };
      const tempId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `temp_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
      const addedProduct = { ...newProduct, id: tempId, _id: tempId, is_delete: 0 };
      await db.products.add(addedProduct);

      // Create opening stock batch in local IndexedDB if initial quantity exists
      if (addedProduct.quantity && Number(addedProduct.quantity) > 0) {
        const openingQty = Number(addedProduct.quantity);
        const openingCost = Number(addedProduct.cost_price || 0);
        const openingBatchDate = toSafeOpeningISOString();
        await db.inventory_batches.put({
          id: `batch_opening_${tempId}`,
          product_id: tempId,
          source_type: "opening_stock",
          source_id: tempId,
          batch_number: "OPENING",
          initial_quantity: openingQty,
          remaining_quantity: openingQty,
          cost_price: openingCost,
          status: "active",
          batch_date: openingBatchDate,
          created_at: openingBatchDate,
          updated_at: new Date().toISOString(),
        });
      }

      await SyncEngine.queueOperation("products", "POST", "/api/products", newProduct, tempId);
      
      onSuccess(addedProduct as any, false);
      onOpenChange(false);
      resetForm();
    } catch (error) {
      console.error("Error adding product:", error);
    } finally {
      setLoading(false);
    }
  }, [itemType, productInStock, costPrice, t, productName, productDescription, productCategory, sellPrice, damagedQuantity, unitOfMeasurement, branch, onSuccess, onOpenChange]);

  const handleEditProduct = useCallback(async () => {
    if (!selectedProduct) return;

    try {
      setLoading(true);
      setValidationError(null);
      const newCostPrice = costPrice === "" ? 0 : Number(costPrice);
      const newSellPrice = sellPrice === "" ? 0 : Number(sellPrice);
      const updatedProduct = {
        type: itemType,
        name: productName,
        description: productDescription,
        category: productCategory,
        ...(itemType === "goods" && {
          sell_price: newSellPrice,
          sell_price_str: sellPrice === "" ? "" : String(sellPrice),
          cost_price: newCostPrice,
          cost_price_str: costPrice === "" ? "" : String(costPrice),
          purchase_price: newCostPrice,
          // Keep existing live inventory and opening baseline - do NOT overwrite opening stock/batch with live stock!
          quantity: selectedProduct.quantity ?? selectedProduct.in_stock ?? 0,
          quantity_str: selectedProduct.quantity_str || String(selectedProduct.quantity ?? selectedProduct.in_stock ?? 0),
          in_stock: selectedProduct.in_stock ?? selectedProduct.quantity ?? 0,
          initial_quantity: (selectedProduct as any).initial_quantity ?? (selectedProduct as any).opening_stock ?? 0,
          initial_cost: newCostPrice,
          damaged_quantity: damagedQuantity === "" ? 0 : Number(damagedQuantity),
          damaged_quantity_str: damagedQuantity === "" ? "" : String(damagedQuantity),
          unit_of_measurement: unitOfMeasurement,
          branch: branch,
        }),
        ...(itemType === "services" && {
          sell_price: newSellPrice,
          sell_price_str: sellPrice === "" ? "" : String(sellPrice),
        }),
      };
      const updatedProductFromServer = { ...selectedProduct, ...updatedProduct };
      await db.products.update(selectedProduct.id, updatedProduct);

      // Sync opening stock batch cost in Dexie if cost price was updated
      if (itemType === "goods") {
        const prodIdStr = String(selectedProduct.id);
        const openingBatches = await db.inventory_batches
          .filter((b: any) => 
            (String(b.product_id) === prodIdStr || String(b.productId) === prodIdStr) && 
            (b.source_type === "opening_stock" || b.batch_number === "OPENING")
          )
          .toArray();
        if (openingBatches.length > 0) {
          for (const ob of openingBatches) {
            if (ob.id) {
              await db.inventory_batches.update(ob.id, {
                cost_price: newCostPrice,
                updated_at: new Date().toISOString(),
              });
            }
          }
        } else {
          // Only create a missing OPENING batch if explicit initial_quantity/opening_stock > 0.
          // Never use `||` with `selectedProduct.quantity` (0 is falsy and would fabricate fake opening stock!).
          const rawOpening = (selectedProduct as any).initial_quantity ?? (selectedProduct as any).opening_stock;
          const openingQty = rawOpening !== undefined && rawOpening !== null ? Number(rawOpening) || 0 : 0;
          if (openingQty > 0) {
            await db.inventory_batches.put({
              id: `batch_opening_${prodIdStr}`,
              product_id: prodIdStr,
              source_type: "opening_stock",
              source_id: prodIdStr,
              batch_number: "OPENING",
              initial_quantity: openingQty,
              remaining_quantity: openingQty,
              cost_price: newCostPrice,
              status: "active",
              batch_date: (selectedProduct as any).created_at || new Date().toISOString(),
              created_at: (selectedProduct as any).created_at || new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
        }
      }

      await SyncEngine.queueOperation("products", "PUT", `/api/products/${selectedProduct.id}`, updatedProduct, String(selectedProduct.id));
      
      onSuccess(updatedProductFromServer as any, true);
      onOpenChange(false);
      resetForm();
    } catch (error) {
      console.error("Error updating product:", error);
    } finally {
      setLoading(false);
    }
  }, [selectedProduct, itemType, productName, productDescription, productCategory, sellPrice, costPrice, damagedQuantity, unitOfMeasurement, branch, onSuccess, onOpenChange]);

  const handleClose = () => {
    onOpenChange(false);
    resetForm();
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <TooltipProvider>
        {/* BAS SIRF YAHAN CHANGES HAIN - BAAKI SAB WAISA HI */}
        <DialogContent className="sm:max-w-[600px] max-w-[95vw] rounded-lg p-4 sm:p-6 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {isEditMode ? t("editProduct") : t("addNewItem")}
            </DialogTitle>
            <DialogDescription>
              {isEditMode ? t("editItemDescription") : t("addItemDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label>{t("type")}</Label>
              <RadioGroup
                value={itemType}
                onValueChange={(value) =>
                  setItemType(value as "goods" | "services")
                }
              >
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="goods" id="goods" />
                    <Label
                      htmlFor="goods"
                      className="font-normal cursor-pointer"
                    >
                      {t("goods")}
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="services" id="services" />
                    <Label
                      htmlFor="services"
                      className="font-normal cursor-pointer"
                    >
                      {t("services")}
                    </Label>
                  </div>
                </div>
              </RadioGroup>
            </div>

            {/* YAHAN BHI SAME GRID HAI - KUCH CHANGE NAHI */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="name">{t("name")}</Label>
                  <span className="text-red-500 text-xs">{t("required")}</span>
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <button type="button" className="cursor-help">
                        <Info className="w-3 h-3 text-gray-400" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t("nameTooltip")}</TooltipContent>
                  </Tooltip>
                </div>
                <Input
                  id="name"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  required
                  aria-required="true"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label htmlFor="description">{t("description")}</Label>
                  <span className="text-xs text-muted-foreground">
                    {t("descriptionMaxChars")}
                  </span>
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <button type="button" className="cursor-help">
                        <Info className="w-3 h-3 text-gray-400" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t("descriptionTooltip")}</TooltipContent>
                  </Tooltip>
                </div>
                <Input
                  id="description"
                  value={productDescription}
                  onChange={(e) => setProductDescription(e.target.value)}
                  maxLength={100}
                />
              </div>
            </div>

            {itemType === "goods" ? (
              <>
                {/* YAHAN BHI SAME GRID HAI */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="sellPrice">{t("sellPrice")}</Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{t("sellPriceTooltip")}</TooltipContent>
                      </Tooltip>
                    </div>
                    <NumericInput
                      id="sellPrice"
                      value={sellPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "" && Number(val) < 0) return;
                        setSellPrice(val);
                      }}
                      placeholder="0"
                      min="0"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="costPrice">
                        {t("costPrice")}
                        {Number(productInStock) > 0 && <span className="text-red-500 ml-0.5">*</span>}
                      </Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{t("costPriceTooltip")}</TooltipContent>
                      </Tooltip>
                    </div>
                    <NumericInput
                      id="costPrice"
                      value={costPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "" && Number(val) < 0) return;
                        setCostPrice(val);
                        if (validationError) setValidationError(null);
                      }}
                      placeholder="0"
                      min="0"
                    />
                    {!isEditMode && Number(productInStock) > 0 && (costPrice === "" || Number(costPrice) <= 0) && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 font-medium mt-1">
                        <Info className="w-3 h-3 shrink-0" />
                        <span>{t("costPriceRequiredForOpeningStock")}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="quantity">
                        {!isEditMode ? t("quantity") : (t("currentStock") || t("quantity"))}
                      </Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {isEditMode 
                            ? (t("currentStockEditTooltip") || "Current stock cannot be edited directly. Please use 'Adjust Stock'.") 
                            : t("quantityTooltip")}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <NumericInput
                      id="quantity"
                      value={productInStock}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "" && Number(val) < 0) return;
                        setProductInStock(val);
                        if (validationError) setValidationError(null);
                      }}
                      placeholder="0"
                      min="0"
                      disabled={isEditMode}
                    />
                    {isEditMode && (
                      <p className="text-[11px] text-muted-foreground">
                        {t("useStockAdjustmentToChangeStock") || "Use 'Adjust Stock' to change inventory quantity."}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="damagedQuantity">
                        {t("damagedQuantity")}
                      </Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t("damagedQuantityTooltip")}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <NumericInput
                      id="damagedQuantity"
                      value={damagedQuantity}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "" && Number(val) < 0) return;
                        setDamagedQuantity(val);
                      }}
                      placeholder="0"
                      min="0"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="unitOfMeasurement">
                        {t("unitOfMeasurement")}
                      </Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{t("unitTooltip")}</TooltipContent>
                      </Tooltip>
                    </div>
                    <Select
                      inputId="unitOfMeasurement"
                      isClearable
                      isSearchable
                      options={sortedUnitOptions}
                      placeholder={t("selectUnit")}
                      styles={selectStyles}
                      value={
                        sortedUnitOptions.find(
                          (unit) => unit.value === unitOfMeasurement,
                        ) || null
                      }
                      onChange={(option: SingleValue<UnitOption>) =>
                        setUnitOfMeasurement(option?.value || "")
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <CategorySelector
                    value={productCategory}
                    onChange={setProductCategory}
                  />
                  <BranchSelector value={branch} onChange={setBranch} />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="sellPrice">{t("sellPrice")}</Label>
                      <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                          <button type="button" className="cursor-help">
                            <Info className="w-3 h-3 text-gray-400" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t("sellPriceServiceTooltip")}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <NumericInput
                      id="sellPrice"
                      value={sellPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val !== "" && Number(val) < 0) return;
                        setSellPrice(val);
                      }}
                      placeholder="0"
                      min="0"
                    />
                  </div>

                  <CategorySelector
                    value={productCategory}
                    onChange={setProductCategory}
                  />
                </div>
              </>
            )}
            {validationError && (
              <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs p-2.5 rounded-lg flex items-center gap-2 mt-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{validationError}</span>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              onClick={isEditMode ? handleEditProduct : handleAddProduct}
              disabled={loading || productName.trim() === ""}
            >
              {loading
                ? t("processing")
                : isEditMode
                  ? t("updateItem")
                  : t("addProduct")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </TooltipProvider>
    </Dialog>
  );
}