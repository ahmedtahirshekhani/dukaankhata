"use client";

import React, { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { NumericInput } from "@/components/ui/numeric-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { XIcon, PlusCircle } from "lucide-react";
import { ProductDropdown } from "@/components/dropdown/product-dropdown";
import { calculateLineTotal } from "@/lib/invoice/calculations";
import { type POSProduct, type Product } from "@/app/[locale]/admin/sales/invoice/new/page";
import { getLocalizedUnitOptions, formatUomDisplay } from "@/lib/uom";

export interface ItemSelectTableProps {
  selectedProducts: POSProduct[];
  handleQuantityChange: (id: number | string, val: string) => void;
  handleQuantityBlur: (id: number | string) => void;
  handleQuantityTypeChange?: (id: number | string, val: "prime" | "damaged") => void;
  handleSellPriceChange: (id: number | string, val: string) => void;
  handleSellPriceBlur: (id: number | string) => void;
  handleDiscountChange?: (id: number | string, val: number) => void;
  handleDiscountTypeChange?: (id: number | string, val: "value" | "percentage") => void;
  handleUomChange?: (id: number | string, val: string) => void;
  handleRemoveProduct: (id: number | string) => void;
  handleSelectProduct: (product: Product) => void;
  handleRowProductChange?: (oldId: number | string, newProduct: Product, isSync?: boolean) => void;
  priceLabel?: string;
  showQtyType?: boolean;
  showDiscount?: boolean;
}

export function ItemSelectTable({
  selectedProducts,
  handleQuantityChange,
  handleQuantityBlur,
  handleQuantityTypeChange,
  handleSellPriceChange,
  handleSellPriceBlur,
  handleDiscountChange,
  handleDiscountTypeChange,
  handleUomChange,
  handleRemoveProduct,
  handleSelectProduct,
  handleRowProductChange,
  priceLabel,
  showQtyType = true,
  showDiscount = true,
}: ItemSelectTableProps) {
  const t = useTranslations("invoice");
  const tCommon = useTranslations("common");
  const tProducts = useTranslations("products");

  const unitOptions = useMemo(() => {
    return getLocalizedUnitOptions((key: string) => tProducts(key));
  }, [tProducts]);

  const isUomMissing = (product: POSProduct) => {
    return (
      product.hadNoUomOriginally ||
      !product.unit_of_measurement ||
      product.unit_of_measurement.trim() === "" ||
      product.unit_of_measurement === "-" ||
      product.unit_of_measurement === "none"
    );
  };

  const truncateDescription = (desc?: string, limit = 80) => {
    if (!desc) return "";
    return desc.length > limit ? `${desc.slice(0, limit)}...` : desc;
  };

  const displayPriceLabel = priceLabel || t("sellPrice") || "Price";

  return (
    <div className="w-full">
      {/* Desktop Table View */}
      <div className="hidden lg:block overflow-x-auto custom-scrollbar">
        <Table className="text-xs w-full">
          <TableHeader className="bg-gray-50/50">
            <TableRow>
              <TableHead className={showQtyType && showDiscount ? "w-[24%] py-2 h-8" : "w-[34%] py-2 h-8"}>
                {t("item")}
              </TableHead>
              <TableHead className="py-2 h-8 whitespace-nowrap">{t("quantity") || "Qty"}</TableHead>
              {showQtyType && <TableHead className="py-2 h-8 whitespace-nowrap">{t("qtyType") || "Type"}</TableHead>}
              <TableHead className="py-2 h-8 whitespace-nowrap">{t("uom") || "UOM"}</TableHead>
              <TableHead className="py-2 h-8 whitespace-nowrap">{displayPriceLabel}</TableHead>
              {showDiscount && <TableHead className="py-2 h-8 whitespace-nowrap">{t("discount") || "Discount"}</TableHead>}
              <TableHead className="py-2 h-8 text-right whitespace-nowrap">
                {t("amount") || "Amount"}
              </TableHead>
              <TableHead className="w-7 py-2 h-8"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {selectedProducts.map((product) => (
              <TableRow key={product.id} className="h-10">
                <TableCell className="py-1">
                  <ProductDropdown
                    resetOnChange={false}
                    value={String(product.id)}
                    onValueChange={(value, newProduct, isSync) => {
                      if (newProduct && handleRowProductChange) {
                        handleRowProductChange(product.id, newProduct as Product, isSync);
                      }
                    }}
                    placeholder={product.name}
                    enableSearch={true}
                    searchPlaceholder={tCommon("searchProduct") || "Search product..."}
                    className="w-full h-7 min-h-7 max-h-7 py-0 text-xs"
                  />
                </TableCell>
                <TableCell className="py-1">
                  <NumericInput
                    value={product.quantityInput ?? String(product.quantity ?? 1)}
                    onChange={(e) => handleQuantityChange(product.id, e.target.value)}
                    onBlur={() => handleQuantityBlur(product.id)}
                    className="w-14 h-7 p-1 text-xs"
                  />
                </TableCell>
                {showQtyType && (
                  <TableCell className="py-1">
                    <Select
                      value={product.quantityType || "prime"}
                      onValueChange={(val) =>
                        handleQuantityTypeChange?.(
                          product.id,
                          val as "prime" | "damaged",
                        )
                      }
                    >
                      <SelectTrigger className="w-[72px] h-7 text-xs bg-white px-2">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="prime" className="text-xs">{t("prime") || "Prime"}</SelectItem>
                        <SelectItem value="damaged" className="text-xs">{t("damaged") || "Damaged"}</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                )}
                <TableCell className="py-1">
                  {!isUomMissing(product) ? (
                    <Select disabled>
                      <SelectTrigger className="w-14 h-7 text-xs bg-gray-50 text-muted-foreground font-medium cursor-not-allowed px-1">
                        <SelectValue placeholder={formatUomDisplay(product.unit_of_measurement)} />
                      </SelectTrigger>
                    </Select>
                  ) : (
                    <Select
                      value={product.unit_of_measurement || ""}
                      onValueChange={(val) => handleUomChange?.(product.id, val)}
                    >
                      <SelectTrigger className="w-20 h-7 text-xs bg-amber-50/70 border-amber-300 text-amber-900 focus:ring-amber-500 font-medium px-1.5">
                        <SelectValue placeholder={t("selectUom") || "Select UOM"} />
                      </SelectTrigger>
                      <SelectContent className="max-h-56 custom-scrollbar">
                        {unitOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} className="text-xs">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </TableCell>
                <TableCell className="py-1">
                  <NumericInput
                    value={product.sellPriceInput ?? String(product.sell_price)}
                    onChange={(e) => handleSellPriceChange(product.id, e.target.value)}
                    onBlur={() => handleSellPriceBlur(product.id)}
                    className="w-20 h-7 text-xs"
                  />
                </TableCell>
                {showDiscount && (
                  <TableCell className="py-1">
                    <div className="flex items-center gap-1">
                      <NumericInput
                        placeholder="0"
                        value={product.discount ?? ""}
                        onChange={(e) =>
                          handleDiscountChange?.(
                            product.id,
                            parseFloat(e.target.value || "0"),
                          )
                        }
                        className="w-12 h-7 text-xs p-1"
                      />
                      <Select
                        value={product.discountType || "value"}
                        onValueChange={(val) =>
                          handleDiscountTypeChange?.(
                            product.id,
                            val as "value" | "percentage",
                          )
                        }
                      >
                        <SelectTrigger className="w-12 h-7 text-xs bg-white px-1">
                          <SelectValue placeholder={t("pkr") || "PKR"} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="value" className="text-xs">PKR</SelectItem>
                          <SelectItem value="percentage" className="text-xs">%</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </TableCell>
                )}
                <TableCell className="py-1 text-right whitespace-nowrap">
                  <span className="font-semibold text-xs text-gray-900 whitespace-nowrap">
                    Rs. {Math.floor(calculateLineTotal(product))}
                  </span>
                </TableCell>
                <TableCell className="py-1 text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveProduct(product.id)}
                    className="h-6 w-6 text-red-500 hover:text-red-700 hover:bg-red-50 p-0"
                  >
                    <XIcon className="w-3.5 h-3.5" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Add Item Row - Desktop */}
      <div className="hidden lg:flex mt-2 items-center">
        <div className={showQtyType && showDiscount ? "w-[24%]" : "w-[34%]"}>
          <ProductDropdown
            resetOnChange
            value={""}
            onValueChange={(value, product) => {
              if (!product) return;
              handleSelectProduct(product as Product);
            }}
            placeholder={
              <div className="flex items-center gap-1.5 text-primary font-medium">
                <PlusCircle className="h-3.5 w-3.5" />
                {selectedProducts.length > 0 ? (t("addAnotherItem") || "Add Another Item") : (t("addItem") || "Add Item")}
              </div>
            }
            enableSearch={true}
            searchPlaceholder={tCommon("searchProduct") || "Search product..."}
            className="h-8 min-h-8 max-h-8 py-0 text-xs"
          />
        </div>
      </div>

      {/* Mobile Card View */}
      <div className="lg:hidden space-y-3">
        {selectedProducts.map((product) => (
          <Card key={product.id} className="p-3 border">
            <div className="space-y-3">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0 flex-1">
                  <ProductDropdown
                    resetOnChange={false}
                    value={String(product.id)}
                    onValueChange={(value, newProduct, isSync) => {
                      if (newProduct && handleRowProductChange) {
                        handleRowProductChange(product.id, newProduct as Product, isSync);
                      }
                    }}
                    placeholder={product.name}
                    enableSearch={true}
                    searchPlaceholder={tCommon("searchProduct") || "Search product..."}
                    className="w-full h-10 min-h-10 max-h-10 py-0 text-sm"
                  />
                  {product.description && product.description !== product.name && (
                    <p className="text-xs text-muted-foreground mt-1 px-1 leading-tight">
                      {truncateDescription(product.description, 80)}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemoveProduct(product.id)}
                  className="h-10 w-10 p-0 text-red-500 shrink-0"
                >
                  <XIcon className="w-4 h-4" />
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground mb-1">
                    {displayPriceLabel}
                  </p>
                  <NumericInput
                    value={product.sellPriceInput ?? String(product.sell_price)}
                    onChange={(e) =>
                      handleSellPriceChange(product.id, e.target.value)
                    }
                    onBlur={() => handleSellPriceBlur(product.id)}
                    className="w-full h-10 text-sm"
                  />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1">
                    {t("qty") || "Qty"} & {t("uom") || "UOM"}
                  </p>
                  <div className="flex gap-1.5">
                    <NumericInput
                      value={product.quantityInput ?? String(product.quantity ?? 1)}
                      onChange={(e) => {
                        handleQuantityChange(product.id, e.target.value);
                      }}
                      onBlur={() => handleQuantityBlur(product.id)}
                      className="w-full h-10 p-1 text-sm"
                    />
                    {!isUomMissing(product) ? (
                      <Select disabled>
                        <SelectTrigger className="w-[4.5rem] h-10 text-xs bg-gray-50 px-1 text-muted-foreground font-medium shrink-0 cursor-not-allowed">
                          <SelectValue placeholder={formatUomDisplay(product.unit_of_measurement)} />
                        </SelectTrigger>
                      </Select>
                    ) : (
                      <Select
                        value={product.unit_of_measurement || ""}
                        onValueChange={(val) => handleUomChange?.(product.id, val)}
                      >
                        <SelectTrigger className="w-20 h-10 text-xs bg-amber-50/70 border-amber-300 text-amber-900 font-medium px-1 shrink-0">
                          <SelectValue placeholder={t("selectUom") || "UOM"} />
                        </SelectTrigger>
                        <SelectContent className="max-h-56 custom-scrollbar">
                          {unitOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              </div>

              {showQtyType && (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground mb-1">
                      {t("qtyType") || "Type"}
                    </p>
                    <Select
                      value={product.quantityType || "prime"}
                      onValueChange={(val) =>
                        handleQuantityTypeChange?.(
                          product.id,
                          val as "prime" | "damaged",
                        )
                      }
                    >
                      <SelectTrigger className="w-full h-10 text-sm bg-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="prime" className="text-xs">{t("prime") || "Prime"}</SelectItem>
                        <SelectItem value="damaged" className="text-xs">{t("damaged") || "Damaged"}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {showDiscount && (
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">{t("discount") || "Discount"}</p>
                      <div className="flex items-center gap-1.5">
                        <NumericInput
                          placeholder="0"
                          value={product.discount ?? ""}
                          onChange={(e) =>
                            handleDiscountChange?.(
                              product.id,
                              parseFloat(e.target.value || "0"),
                            )
                          }
                          className="h-10 text-sm p-1 flex-1 min-w-0"
                        />
                        <Select
                          value={product.discountType || "value"}
                          onValueChange={(val) =>
                            handleDiscountTypeChange?.(
                              product.id,
                              val as "value" | "percentage",
                            )
                          }
                        >
                          <SelectTrigger className="w-16 h-10 text-xs px-1 shrink-0">
                            <SelectValue placeholder={t("pkr") || "PKR"} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="value" className="text-xs">PKR</SelectItem>
                            <SelectItem value="percentage" className="text-xs">%</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!showQtyType && showDiscount && (
                <div>
                  <p className="text-xs text-muted-foreground mb-1">{t("discount") || "Discount"}</p>
                  <div className="flex items-center gap-1.5">
                    <NumericInput
                      placeholder="0"
                      value={product.discount ?? ""}
                      onChange={(e) =>
                        handleDiscountChange?.(
                          product.id,
                          parseFloat(e.target.value || "0"),
                        )
                      }
                      className="h-10 text-sm p-1 flex-1"
                    />
                    <Select
                      value={product.discountType || "value"}
                      onValueChange={(val) =>
                        handleDiscountTypeChange?.(
                          product.id,
                          val as "value" | "percentage",
                        )
                      }
                    >
                      <SelectTrigger className="w-16 h-10 text-xs px-1">
                        <SelectValue placeholder={t("pkr") || "PKR"} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="value" className="text-xs">PKR</SelectItem>
                        <SelectItem value="percentage" className="text-xs">%</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t flex justify-between items-center">
                <p className="text-sm font-medium text-muted-foreground">
                  {t("amount") || "Amount"}
                </p>
                <p className="font-bold text-sm whitespace-nowrap">
                  Rs. {Math.floor(calculateLineTotal(product))}
                </p>
              </div>
            </div>
          </Card>
        ))}

        {/* Add Item - Mobile */}
        <div>
          <ProductDropdown
            resetOnChange
            value={""}
            onValueChange={(value, product) => {
              if (!product) return;
              handleSelectProduct(product as Product);
            }}
            placeholder={
              <div className="flex items-center gap-1.5 text-primary font-medium">
                <PlusCircle className="h-4 w-4" />
                {selectedProducts.length > 0 ? (t("addAnotherItem") || "Add Another Item") : (t("addItem") || "Add Item")}
              </div>
            }
            enableSearch={true}
            searchPlaceholder={tCommon("searchProduct") || "Search product..."}
            className="h-11 min-h-11 max-h-11 py-0 text-sm"
          />
        </div>
      </div>
    </div>
  );
}
