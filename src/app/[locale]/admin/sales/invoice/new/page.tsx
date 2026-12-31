"use client";

export const dynamic = "force-dynamic";

import React, { useRef, useState, useEffect, useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { ProductDropdown } from "@/components/dropdown/product-dropdown";
import { ItemSelectTable } from "@/components/invoice/item-select-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InvoicePreviewDialog } from "@/components/invoice/invoice-preview-dialog";
import {
  InvoicePreview,
  type InvoiceProduct,
  type InvoiceCharge,
} from "@/components/invoice/invoice-preview";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { ErrorDialog } from "@/components/dialogs/error-dialog";
import { PartyDropdown } from "@/components/dropdown/party-dropdown";
import { calculateLineTotal } from "@/lib/invoice/calculations";
import {
  EMPTY_SOCIAL_PROFILES,
  parseSocialProfiles,
  socialProfilesStorageKey,
  type SocialProfiles,
} from "@/lib/invoice/social-profiles";
import { XIcon, Loader2Icon, ArrowLeftIcon } from "lucide-react";
import {
  InvoicePaymentLines,
  createPaymentLine,
  type InvoicePaymentLine,
} from "@/components/invoice/invoice-payment-lines";
import { db } from "@/lib/db/offline-db";
import {
  buildStoredOrderPayment,
  getPaymentSplits,
  toClientPaymentPayload,
} from "@/lib/payment-methods/payment-splits";
import { SyncEngine } from "@/lib/sync/sync-engine";
import { updateOfflinePartyBalance } from "@/lib/ledger/offline-ledger";
import { useOfflinePaymentMethods } from "@/lib/hooks/useOfflineData";
import { generateReferenceNumber, setDateToCurrentTime } from "@/lib/utils";

import { DatePicker } from "@/components/ui/date-picker";
import { toHTMLDateString, toSafeISOString, getTodayHTMLDate } from "@/lib/date-utils";

const getTodayDateString = () => getTodayHTMLDate();
const HIDE_OVERSTOCK_WARNING_KEY = "setting_hideNegativeStockWarning";

export type Product = {
  id: number | string;
  name: string;
  description?: string;
  sell_price: number;
  cost_price?: number;
  price?: number;
  unit_of_measurement?: string;
  quantity?: number;
  in_stock?: number;
  damaged_quantity?: number;
  type?: string;
};

type Customer = {
  id: number | string;
  _id?: number | string;
  name: string;
  email?: string;
  phone?: string;
  type?: string;
};

export interface POSProduct extends Product {
  quantity: number;
  quantityInput?: string;
  stockOnHand?: number;
  quantityType?: "prime" | "damaged";
  discount?: number;
  discountType?: "value" | "percentage";
  discountInput?: string;
  sellPriceInput?: string;
  hadNoUomOriginally?: boolean;
}

export default function NewInvoicePage() {
  const t = useTranslations("invoice");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const editOrderId = searchParams.get("edit");
  const locale = useLocale();

  const { data: session } = useSession();
  const paymentMethods = useOfflinePaymentMethods() || [];
  const [selectedProducts, setSelectedProducts] = useState<POSProduct[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null,
  );
  const [invoiceNo, setInvoiceNo] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [addDueDate, setAddDueDate] = useState<boolean>(false);
  const [dueDate, setDueDate] = useState<string>(getTodayDateString());
  const [todayIso, setTodayIso] = useState<string>(getTodayDateString());
  const [charges, setCharges] = useState<
    Array<{ id: string; item: string; value: number }>
  >([]);
  const [showAddCharge, setShowAddCharge] = useState<boolean>(false);
  const [newChargeItem, setNewChargeItem] = useState<string>("");
  const [newChargeValue, setNewChargeValue] = useState<string>("");
  const [showInvoicePreview, setShowInvoicePreview] = useState<boolean>(false);
  const [overallDiscount, setOverallDiscount] = useState<number>(0);
  const [overallDiscountType, setOverallDiscountType] = useState<
    "value" | "percentage"
  >("value");
  const [shippingCharges, setShippingCharges] = useState<number>(0);
  const [customerNotes, setCustomerNotes] = useState<string>("");
  const [showOverstockDialog, setShowOverstockDialog] = useState(false);
  const [dontShowOverstockAgain, setDontShowOverstockAgain] = useState(false);
  const [overstockItems, setOverstockItems] = useState<
    { name: string; requested: number; inStock: number }[]
  >([]);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [showOrderCreatedDialog, setShowOrderCreatedDialog] = useState(false);
  const [saveError, setSaveError] = useState<string>("");
  const [showSaveErrorDialog, setShowSaveErrorDialog] = useState(false);
  const [createdOrderShareData, setCreatedOrderShareData] = useState<{
    customerName: string;
    phone: string;
    customerEmail?: string;
    invoiceNo: string;
    saleDate: string;
    dueDate: string | null;
    products: InvoiceProduct[];
    subtotal: number;
    charges: InvoiceCharge[];
    overallDiscount: number;
    shippingCharges: number;
    total: number;
    paidAmount: number;
    paidDate: string | null;
    noPaymentAtAll: boolean;
    paymentSplits?: { method: string; amount: number; methodName?: string }[];
    companyName: string;
    customerNotes: string;
  } | null>(null);
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const invoiceShareRef = useRef<HTMLDivElement | null>(null);
  const [shareCompanyLogo, setShareCompanyLogo] = useState<string | null>(null);
  const [shareCompanyAddress, setShareCompanyAddress] = useState("");
  const [shareCompanyPhone, setShareCompanyPhone] = useState("");
  const [shareCompanyEmail, setShareCompanyEmail] = useState("");
  const [shareSocialProfiles, setShareSocialProfiles] = useState<SocialProfiles>({
    ...EMPTY_SOCIAL_PROFILES,
  });

  const [paymentLines, setPaymentLines] = useState<InvoicePaymentLine[]>([
    createPaymentLine({ key: "pay_1" }),
  ]);
  const [orderSaved, setOrderSaved] = useState(false);

  const isCashSale = selectedCustomer?.name?.toLowerCase()?.includes("cash") || selectedCustomer?.type === "cash";

  const getSalePrice = (product: POSProduct) => product.sell_price;
  const sanitizeOverallDiscount = (
    value: number,
    type: "value" | "percentage" = overallDiscountType,
  ) => {
    if (Number.isNaN(value)) return 0;
    const positive = Math.max(0, value);
    return type === "percentage" ? Math.min(positive, 100) : positive;
  };

  const handleOverallDiscountInputChange = (rawValue: string) => {
    const value = parseFloat(rawValue);
    setOverallDiscount(sanitizeOverallDiscount(value));
  };

  const handleOverallDiscountTypeChange = (type: "value" | "percentage") => {
    setOverallDiscountType(type);
    setOverallDiscount((prev) => sanitizeOverallDiscount(prev, type));
  };

  const formatUom = (uom?: string) =>
    uom ? uom.charAt(0).toUpperCase() + uom.slice(1) : "-";
  const truncateDescription = (desc?: string, limit = 100) => {
    if (!desc) return "";
    return desc.length > limit ? `${desc.slice(0, limit)}...` : desc;
  };
  const normalizeQuantity = (value: number, fallback = 1) => {
    if (Number.isNaN(value)) return fallback;
    return Math.max(0, value);
  };

  useEffect(() => {
    const loadEditOrder = async () => {
      if (editOrderId) {
        try {
          let order = await db.orders.get(editOrderId);
          if (!order) {
            order = await db.orders.where("id").equals(editOrderId).first() ||
                    await db.orders.where("_id").equals(editOrderId).first();
          }
          if (!order) {
            try {
              const res = await fetch(`/api/orders/${editOrderId}`);
              if (res.ok) {
                order = await res.json();
              }
            } catch (err) {
              console.error("Failed to fetch order from API:", err);
            }
          }

          if (order) {
            if (!order.invoice_no) {
              setInvoiceNo(generateReferenceNumber("INV"));
            } else {
              setInvoiceNo(order.invoice_no);
            }

            const rawSaleDate = order.sale_date || order.created_at || order.date || order.order_date;
            const parsedDate = toHTMLDateString(rawSaleDate) || getTodayDateString();
            setSelectedDate(parsedDate);

            if (order.due_date) {
              const parsedDueDate = toHTMLDateString(order.due_date);
              if (parsedDueDate) {
                setAddDueDate(true);
                setDueDate(parsedDueDate);
              } else {
                setAddDueDate(false);
              }
            } else {
              setAddDueDate(false);
            }

            let customer = await db.parties.get(order.customer_id);
            if (!customer && order.customer_id) {
              customer = await db.parties.where("id").equals(order.customer_id).first() ||
                         await db.parties.where("_id").equals(order.customer_id).first();
            }
            if (!customer && order.customer) {
              customer = {
                id: order.customer_id,
                _id: order.customer_id,
                name: order.customer.name,
                phone: order.customer.phone,
                email: order.customer.email,
                type: order.customer.type
              };
            }
            if (customer) {
              setSelectedCustomer({
                id: customer.id || customer._id,
                _id: customer._id || customer.id,
                name: customer.name,
                phone: customer.phone,
                email: customer.email,
                type: customer.type
              });
            }

            let orderItems = order.items;
            if (typeof orderItems === "string") {
              try { orderItems = JSON.parse(orderItems); } catch (e) { }
            }

            if (orderItems && Array.isArray(orderItems)) {
              const items: POSProduct[] = orderItems.map((item: any) => ({
                id: item.product_id || item.id,
                name: item.name,
                description: item.description,
                quantity: normalizeQuantity(Number(item.quantity ?? 1)),
                quantityInput: item.quantity_str || String(normalizeQuantity(Number(item.quantity ?? 1))),
                quantityType: item.quantityType || "prime",
                sell_price: item.price ?? item.sell_price ?? 0,
                sellPriceInput: String(item.price ?? item.sell_price ?? 0),
                discount: parseFloat(item.discount) || 0,
                discountType: item.discountType || "value",
                discountInput: String(item.discount || "0"),
                unit_of_measurement: item.unit_of_measurement
              }));
              setSelectedProducts(items);
            }

            setCharges(order.charges || []);
            setOverallDiscount(parseFloat(order.overallDiscount?.toString() || "0"));
            setShippingCharges(parseFloat(order.shippingCharges?.toString() || "0"));
            if (order.customer_notes) setCustomerNotes(order.customer_notes);

            if (order.payment && !order.payment.no_payment_at_all) {
              const splits = getPaymentSplits(order);
              if (splits.length > 0) {
                setPaymentLines(
                  splits.map((split, index) =>
                    createPaymentLine({
                      key: `pay_edit_${index}`,
                      method: split.method,
                      amount: split.amount,
                    }),
                  ),
                );
              }
            }
          }
        } catch (error) {
          console.error("Error loading order for edit:", error);
        }
      } else {
        generateInvoiceNo();
      }
    };
    loadEditOrder();
  }, [editOrderId]);

  useEffect(() => {
    setCustomerNotes((prev) =>
      prev === "" ? t("thanksForYourBusiness") : prev,
    );
  }, [t]);

  useEffect(() => {
    const loadShareBranding = async () => {
      try {
        const tenantInfo =
          typeof window !== "undefined" ? localStorage.getItem("tenant_info") : null;
        const wsId = tenantInfo
          ? JSON.parse(tenantInfo).userId
          : (session?.user as any)?.id || "";

        if (typeof window !== "undefined") {
          setShareCompanyLogo(localStorage.getItem(`companyLogo_${wsId}`));
          setShareCompanyAddress(localStorage.getItem(`companyAddress_${wsId}`) || "");
          setShareCompanyPhone(localStorage.getItem(`companyPhone_${wsId}`) || "");
          setShareCompanyEmail(localStorage.getItem(`companyEmail_${wsId}`) || "");
          setShareSocialProfiles(
            parseSocialProfiles(localStorage.getItem(socialProfilesStorageKey(wsId))),
          );
        }

        const res = await fetch(`/${locale}/api/configuration/assets`);
        if (!res.ok) return;
        const data = await res.json();
        const socialProfiles = parseSocialProfiles(data.socialProfiles);
        setShareCompanyLogo(data.companyLogo || null);
        setShareCompanyAddress(data.companyAddress || "");
        setShareCompanyPhone(data.companyPhone || "");
        setShareCompanyEmail(data.companyEmail || "");
        setShareSocialProfiles(socialProfiles);
        if (typeof window !== "undefined") {
          localStorage.setItem(
            socialProfilesStorageKey(wsId),
            JSON.stringify(socialProfiles),
          );
        }
      } catch (err) {
        console.error("Failed to load invoice share branding", err);
      }
    };

    loadShareBranding();
    window.addEventListener("companyDetailsUpdated", loadShareBranding);
    return () => {
      window.removeEventListener("companyDetailsUpdated", loadShareBranding);
    };
  }, [locale, session]);

  const generateInvoiceNo = () => {
    setInvoiceNo(generateReferenceNumber("INV"));
  };

  const handleClear = () => {
    setSelectedProducts([]);
    setSelectedCustomer(null);
    generateInvoiceNo();
    setSelectedDate(getTodayDateString());
    setAddDueDate(false);
    setDueDate(getTodayDateString());
    setCharges([]);
    setShowAddCharge(false);
    setNewChargeItem("");
    setNewChargeValue("");
    setOverallDiscount(0);
    setOverallDiscountType("value");
    setShippingCharges(0);
    setCustomerNotes("");
    setPaymentLines([createPaymentLine({ key: "pay_1" })]);
    setSaveError("");
    setCreatedOrderShareData(null);
  };

  const handleSelectProduct = (product: Product) => {
    const productId = product.id;
    if (!product) return;
    setSaveError("");
    const hadNoUom =
      !product.unit_of_measurement ||
      product.unit_of_measurement.trim() === "" ||
      product.unit_of_measurement === "-" ||
      product.unit_of_measurement === "none";

    if (selectedProducts.some((p) => p.id === productId)) {
      setSelectedProducts(
        selectedProducts.map((p) =>
          p.id === productId
            ? {
              ...p,
              quantity: p.quantity + 1,
              quantityInput: String(p.quantity + 1),
            }
            : p,
        ),
      );
    } else {
      setSelectedProducts([
        ...selectedProducts,
        {
          ...product,
          quantity: 1,
          quantityInput: "1",
          stockOnHand: Number(product.quantity ?? product.in_stock ?? 0),
          quantityType: "prime",
          sell_price: product.sell_price ?? 0,
          sellPriceInput: String(product.sell_price ?? 0),
          discount: 0,
          discountType: "value",
          discountInput: "0",
          hadNoUomOriginally: hadNoUom,
          unit_of_measurement: product.unit_of_measurement || "",
        },
      ]);
    }
  };

  const handleRowProductChange = (oldId: number | string, newProduct: Product, isSync?: boolean) => {
    if (!newProduct) return;
    const hadNoUom =
      !newProduct.unit_of_measurement ||
      newProduct.unit_of_measurement.trim() === "" ||
      newProduct.unit_of_measurement === "-" ||
      newProduct.unit_of_measurement === "none";
    
    setSelectedProducts((current) => {
      return current.map((p) => {
        if (p.id === oldId) {
          const isSameProduct = isSync || p.name === newProduct.name;
          return {
            ...p,
            id: newProduct.id,
            name: newProduct.name,
            description: newProduct.description,
            unit_of_measurement: newProduct.unit_of_measurement || "",
            hadNoUomOriginally: hadNoUom,
            ...(newProduct.quantity !== undefined || newProduct.in_stock !== undefined
              ? { stockOnHand: Number(newProduct.quantity ?? newProduct.in_stock ?? 0) }
              : {}),
            ...(isSameProduct ? {} : {
              sell_price: newProduct.sell_price ?? 0,
              sellPriceInput: String(newProduct.sell_price ?? 0)
            })
          };
        }
        return p;
      });
    });
  };

  const handleUomChange = (productId: number | string, newUom: string) => {
    setSelectedProducts((current) =>
      current.map((p) =>
        p.id === productId
          ? {
              ...p,
              unit_of_measurement: newUom,
            }
          : p
      )
    );
  };

  const handleSelectCustomer = (customerId: string, customer?: Customer) => {
    if (!customer) return;
    if (customer) {
      setSelectedCustomer(customer);
      setSaveError("");
    }
  };

  const handleQuantityChange = (
    productId: number | string,
    rawQuantity: string,
  ) => {
    setSelectedProducts(
      selectedProducts.map((p) =>
        p.id === productId
          ? {
            ...p,
            quantityInput: rawQuantity,
            quantity:
              rawQuantity.trim() === ""
                ? p.quantity
                : normalizeQuantity(Number.parseFloat(rawQuantity), p.quantity),
          }
          : p,
      ),
    );
  };

  const handleQuantityBlur = (productId: number | string) => {
    setSelectedProducts((current) =>
      current.map((p) =>
        p.id === productId
          ? {
            ...p,
            quantityInput: p.quantityInput?.trim() && !Number.isNaN(Number.parseFloat(p.quantityInput))
              ? p.quantityInput
              : String(p.quantity),
          }
          : p,
      ),
    );
  };

  const handleDiscountChange = (
    productId: number | string,
    newDiscount: number,
  ) => {
    const safeDiscount = Number.isNaN(newDiscount)
      ? 0
      : Math.max(0, newDiscount);
    setSelectedProducts(
      selectedProducts.map((p) =>
        p.id === productId ? { ...p, discount: safeDiscount } : p,
      ),
    );
  };

  const handleDiscountTypeChange = (
    productId: number | string,
    newType: "value" | "percentage",
  ) => {
    setSelectedProducts(
      selectedProducts.map((p) =>
        p.id === productId ? { ...p, discountType: newType } : p,
      ),
    );
  };

  const handleQuantityTypeChange = (
    productId: number | string,
    newType: "prime" | "damaged",
  ) => {
    setSelectedProducts(
      selectedProducts.map((p) =>
        p.id === productId ? { ...p, quantityType: newType } : p,
      ),
    );
  };

  const handleSellPriceChange = (
    productId: number | string,
    rawSellPrice: string,
  ) => {
    const parsedPrice = parseFloat(rawSellPrice);
    const safePrice = Number.isNaN(parsedPrice)
      ? 0
      : Math.max(0, parsedPrice);
    setSelectedProducts(
      selectedProducts.map((p) =>
        p.id === productId
          ? {
            ...p,
            sell_price: safePrice,
            sellPriceInput: rawSellPrice,
          }
          : p,
      ),
    );
  };

  const handleSellPriceBlur = (productId: number | string) => {
    setSelectedProducts((current) =>
      current.map((p) =>
        p.id === productId
          ? {
            ...p,
            sellPriceInput: String(p.sell_price),
          }
          : p,
      ),
    );
  };

  const handleRemoveProduct = (productId: number | string) => {
    const target = selectedProducts.find((p) => p.id === productId);
    if (!target) return;

    if (target.quantity > 1) {
      handleQuantityChange(productId, String(target.quantity - 1));
      return;
    }

    setSelectedProducts(selectedProducts.filter((p) => p.id !== productId));
    setSaveError("");
  };

  const total = selectedProducts.reduce(
    (sum, product) => sum + calculateLineTotal(product),
    0,
  );

  const handleAddNewCharge = () => {
    if (newChargeItem.trim() && newChargeValue) {
      setCharges([
        ...charges,
        {
          id: Date.now().toString(),
          item: newChargeItem,
          value: parseFloat(newChargeValue) || 0,
        },
      ]);
      setNewChargeItem("");
      setNewChargeValue("");
    }
  };

  const handleChargeChange = (
    id: string,
    field: "item" | "value",
    val: string | number,
  ) => {
    setCharges(
      charges.map((charge) =>
        charge.id === id
          ? {
            ...charge,
            [field]:
              field === "value" ? parseFloat(val.toString()) || 0 : val,
          }
          : charge,
      ),
    );
  };

  const handleRemoveCharge = (id: string) => {
    setCharges(charges.filter((charge) => charge.id !== id));
  };

  const pendingCharge =
    newChargeItem.trim() || newChargeValue
      ? {
        id: "pending",
        item: newChargeItem.trim() || t("adjustment"),
        value: parseFloat(newChargeValue) || 0,
      }
      : null;
  const displayCharges = pendingCharge ? [...charges, pendingCharge] : charges;

  const chargesTotal = displayCharges.reduce(
    (sum, charge) => sum + charge.value,
    0,
  );
  const overallDiscountNum = sanitizeOverallDiscount(overallDiscount || 0);
  const overallDiscountAmount =
    overallDiscountType === "percentage"
      ? (total * overallDiscountNum) / 100
      : overallDiscountNum;
  const shippingChargesNum = shippingCharges || 0;
  const finalTotal = Math.max(
    0,
    total -
    Math.min(overallDiscountAmount, total) +
    shippingChargesNum +
    chargesTotal,
  );

  const paymentSplits = useMemo(() => {
    return paymentLines
      .map((line, index) => {
        const enteredAmount = line.amount === "" ? 0 : Number(line.amount) || 0;
        const amount =
          isCashSale &&
          paymentLines.length === 1 &&
          index === 0 &&
          line.amount === ""
            ? Math.floor(finalTotal)
            : enteredAmount;

        return {
          method: line.method,
          amount,
        };
      })
      .filter((line) => line.amount > 0);
  }, [finalTotal, isCashSale, paymentLines]);

  const receivedAmount = useMemo(
    () => paymentSplits.reduce((sum, split) => sum + split.amount, 0),
    [paymentSplits],
  );

  const handleSaveOrder = async () => {
    if (!selectedCustomer || selectedProducts.length === 0) {
      setSaveError(t("selectPartyAndItemsError"));
      setShowSaveErrorDialog(true);
      return;
    }

    if (receivedAmount > Math.floor(finalTotal)) {
      setSaveError(t("paymentGreaterError") || "Payment cannot be greater than Total Amount");
      setShowSaveErrorDialog(true);
      return;
    }
    if (receivedAmount > 0 && paymentSplits.some((split) => !split.method)) {
      setSaveError(t("paymentMethodRequired") || "Payment Method is required");
      setShowSaveErrorDialog(true);
      return;
    }

    setSaveError("");
    if (!invoiceNo) {
      return;
    }

    const hideOverstockWarning =
      typeof window !== "undefined" &&
      localStorage.getItem(HIDE_OVERSTOCK_WARNING_KEY) === "true";

    if (hideOverstockWarning) {
      executeCreateOrder();
      return;
    }

    // Check current inventory before saving; POSProduct.quantity is the sale quantity.
    const items: { name: string; requested: number; inStock: number }[] = [];
    setIsCreatingOrder(true);
    try {
      const oldOrder = editOrderId ? await db.orders.get(editOrderId) : undefined;
      const oldOrderItems = Array.isArray(oldOrder?.items) ? oldOrder.items : [];

      for (const selected of selectedProducts) {
        const isGoods =
          !selected.type || selected.type === "goods" || selected.type === "good";
        if (!isGoods) continue;

        const productId = String(selected.id);
        let inventory = await db.products.get(productId);
        if (!inventory) {
          inventory = await db.products.where("_id").equals(productId).first();
        }

        const isDamaged = selected.quantityType === "damaged";
        const previousQuantity = oldOrderItems.reduce((sum: number, item: any) => {
          const itemProductId = String(item.product_id ?? item.id ?? "");
          const itemQuantityType = item.quantityType || "prime";
          return itemProductId === productId && itemQuantityType === (selected.quantityType || "prime")
            ? sum + (Number(item.quantity) || 0)
            : sum;
        }, 0);
        const stockOnHand = Number(
          isDamaged
            ? inventory?.damaged_quantity ?? selected.damaged_quantity ?? 0
            : inventory?.quantity ?? inventory?.in_stock ?? selected.stockOnHand ?? selected.in_stock ?? 0,
        );
        const availableStock = stockOnHand + previousQuantity;
        const requestedQty = Number(selected.quantity ?? 1);
        if (requestedQty > availableStock) {
          items.push({
            name: selected.name,
            requested: requestedQty,
            inStock: availableStock,
          });
        }
      }
    } catch (error) {
      console.error("Failed to check inventory before saving invoice:", error);
      setSaveError(t("stockCheckFailed"));
      setShowSaveErrorDialog(true);
      return;
    } finally {
      setIsCreatingOrder(false);
    }

    if (items.length > 0) {
      setDontShowOverstockAgain(false);
      setOverstockItems(items);
      setShowOverstockDialog(true);
      return;
    }

    executeCreateOrder();
  };

  const executeCreateOrder = async () => {
    const saleDateISO = toSafeISOString(selectedDate);
    const storedPayment = buildStoredOrderPayment({
      splits: paymentSplits,
      paidDate: saleDateISO,
      noPaymentAtAll: receivedAmount <= 0,
    });
    await handleCreateOrder({
      paidAmount: storedPayment?.paid_amount || 0,
      paymentMethod: storedPayment?.method || "",
      paidDate: saleDateISO,
      noPaymentAtAll: !storedPayment || storedPayment.no_payment_at_all,
      splits: storedPayment?.splits,
    });
  };

  const handleOverstockConfirm = () => {
    if (dontShowOverstockAgain && typeof window !== "undefined") {
      localStorage.setItem(HIDE_OVERSTOCK_WARNING_KEY, "true");
    }
    setDontShowOverstockAgain(false);
    setShowOverstockDialog(false);
    setOverstockItems([]);
    executeCreateOrder();
  };

  const handleOverstockCancel = () => {
    setDontShowOverstockAgain(false);
    setOverstockItems([]);
  };

  const normalizeWhatsAppNumber = (phone?: string) => {
    if (!phone) return "";
    let normalized = phone.replace(/[^\d+]/g, "");

    if (normalized.startsWith("0")) {
      normalized = `+92${normalized.slice(1)}`;
    } else if (!normalized.startsWith("+") && normalized.startsWith("92")) {
      normalized = `+${normalized}`;
    } else if (!normalized.startsWith("+")) {
      normalized = `+${normalized}`;
    }

    return normalized;
  };

  const getWhatsAppNumberForLink = () => {
    const phone = normalizeWhatsAppNumber(createdOrderShareData?.phone);
    return phone.replace(/\D/g, "");
  };

  const getWhatsAppLink = () => {
    if (!createdOrderShareData) return "";
    const normalizedNumber = getWhatsAppNumberForLink();
    if (!normalizedNumber) return "";

    const message = t("whatsappOrderMessage", {
      customerName: createdOrderShareData.customerName || t("customer"),
      invoiceNo: createdOrderShareData.invoiceNo,
      currency: t("currencySymbol"),
      total: Math.floor(createdOrderShareData.total),
    });

    return `https://wa.me/${normalizedNumber}?text=${encodeURIComponent(message)}`;
  };

  const handleSendInvoicePdfOnWhatsApp = async () => {
    if (!createdOrderShareData || !invoiceShareRef.current) return;

    const whatsappNumber = getWhatsAppNumberForLink();
    if (!whatsappNumber) return;

    setIsSendingWhatsApp(true);
    try {
      const mod = await import("html2pdf.js");
      const html2pdf = (mod as any).default || mod;

      const pdfBlob: Blob = await html2pdf()
        .set({
          margin: 10,
          filename: `${createdOrderShareData.invoiceNo}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        })
        .from(invoiceShareRef.current)
        .outputPdf("blob");

      const message = t("whatsappOrderMessage", {
        customerName: createdOrderShareData.customerName || t("customer"),
        invoiceNo: createdOrderShareData.invoiceNo,
        currency: t("currencySymbol"),
        total: Math.floor(createdOrderShareData.total),
      });

      const pdfFile = new File(
        [pdfBlob],
        `${createdOrderShareData.invoiceNo}.pdf`,
        {
          type: "application/pdf",
        },
      );

      if (
        typeof navigator !== "undefined" &&
        navigator.share &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [pdfFile] })
      ) {
        await navigator.share({
          files: [pdfFile],
          title: createdOrderShareData.invoiceNo,
          text: message,
        });
        return;
      }

      const whatsappLink = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;
      window.open(whatsappLink, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("Failed to send invoice PDF on WhatsApp:", error);
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  const handleCreateOrder = async (paymentDetails: {
    paymentMethod: string;
    paidAmount: number;
    paidDate: string | null;
    noPaymentAtAll: boolean;
    splits?: { method: string; amount: number }[];
  }) => {
    if (!selectedCustomer || selectedProducts.length === 0 || !invoiceNo) {
      return;
    }

    const shareData = {
      customerName: selectedCustomer.name,
      phone: selectedCustomer.phone || "",
      customerEmail: selectedCustomer.email || "",
      invoiceNo,
      saleDate: selectedDate,
      dueDate: addDueDate ? dueDate : null,
      products: selectedProducts.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        quantity: p.quantity,
        quantity_str: p.quantityInput || String(p.quantity),
        quantityType: p.quantityType,
        sell_price: p.sell_price,
        unit_of_measurement: p.unit_of_measurement,
        discount: p.discount,
        discountType: p.discountType,
      })),
      subtotal: total,
      charges: displayCharges.map((c) => ({ item: c.item, value: c.value })),
      overallDiscount: overallDiscountAmount,
      shippingCharges: shippingChargesNum,
      total: finalTotal,
      paidAmount: paymentDetails.paidAmount,
      paidDate: paymentDetails.paidDate,
      noPaymentAtAll: paymentDetails.noPaymentAtAll,
      paymentSplits: paymentDetails.splits,
      companyName: session?.user?.company || session?.user?.name || "",
      customerNotes,
    };

    setIsCreatingOrder(true);
    try {
      const payload = {
        invoiceNo,
        customerId: selectedCustomer.id,
        saleDate: toSafeISOString(selectedDate),
        dueDate: addDueDate && dueDate ? toSafeISOString(dueDate) : null,
        products: selectedProducts.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          quantity: p.quantity,
          quantity_str: p.quantityInput || String(p.quantity),
          quantityType: p.quantityType || "prime",
          price: p.sell_price,
          discount: p.discount || 0,
          discountType: p.discountType || "value",
          unit_of_measurement: p.unit_of_measurement,
          cost_price: Number((p as any).cost_price ?? (p as any).purchase_price ?? 0),
        })),
        subtotal: total,
        charges: displayCharges.map((c) => ({
          item: c.item,
          value: c.value,
        })),
        overallDiscount: overallDiscountAmount,
        shippingCharges: shippingChargesNum,
        total: finalTotal,
        payment: toClientPaymentPayload(
          buildStoredOrderPayment({
            splits: paymentDetails.splits,
            method: paymentDetails.paymentMethod,
            paidAmount: paymentDetails.paidAmount,
            paidDate: paymentDetails.paidDate,
            noPaymentAtAll: paymentDetails.noPaymentAtAll,
          }),
        ),
        customerNotes,
      };

      const now = new Date().toISOString();
      const localOrderId = editOrderId || `local_order_${Date.now()}`;
      const { adjustOfflineStock } = await import('@/lib/db/offline-stock-manager');

      // 1. If editing, revert old stock and balance
      if (editOrderId) {
        const oldOrder = await db.orders.get(editOrderId);
        if (oldOrder) {
          // Revert old stock
          if (oldOrder.items && Array.isArray(oldOrder.items)) {
            for (const item of oldOrder.items) {
              if (item.product_id) {
                const productDoc = await db.products.get(item.product_id.toString());
                if (productDoc && (!productDoc.type || productDoc.type === "goods" || productDoc.type === "good")) {
                  if (item.quantityType === "damaged") {
                    const currentQty = parseFloat(productDoc.damaged_quantity?.toString() || "0");
                    const newQty = Math.round((currentQty + (Number(item.quantity) || 0)) * 100000) / 100000;
                    await db.products.update(item.product_id.toString(), { damaged_quantity: newQty });
                  } else {
                    await adjustOfflineStock(item.product_id.toString(), Number(item.quantity) || 0);
                  }
                }
              }
            }
          }

          // Revert old balance
          const oldPaid = oldOrder.payment && !oldOrder.payment.no_payment_at_all ? (oldOrder.payment.paid_amount || 0) : 0;
          const oldNetAmount = (oldOrder.total_amount || 0) - oldPaid;
          if (oldNetAmount !== 0 && oldOrder.customer_id) {
            await updateOfflinePartyBalance(oldOrder.customer_id.toString(), -oldNetAmount);
          }
        }
      }

      const finalSaleDate = toSafeISOString(selectedDate);

      // 2. Insert or Update Order locally
      const orderData: any = {
        id: localOrderId,
        customer_id: (selectedCustomer.id || (selectedCustomer as any)._id || "").toString(),
        total_amount: finalTotal,
        subtotal: total,
        invoice_no: invoiceNo || null,
        sale_date: finalSaleDate,
        order_date: finalSaleDate,
        date: finalSaleDate,
        due_date: addDueDate && dueDate ? toSafeISOString(dueDate) : null,
        charges: displayCharges,
        overallDiscount: overallDiscountAmount,
        shippingCharges: shippingChargesNum,
        payment: paymentDetails.noPaymentAtAll
          ? null
          : buildStoredOrderPayment({
              splits: paymentDetails.splits,
              method: paymentDetails.paymentMethod,
              paidAmount: paymentDetails.paidAmount,
              paidDate: paymentDetails.paidDate,
              noPaymentAtAll: paymentDetails.noPaymentAtAll,
            }),
        customer_notes: customerNotes || null,
        user_id: (session?.user as any)?.id || "",
        status: "completed",
        created_at: now,
        updated_at: now,
        items: selectedProducts.map(p => ({
          product_id: (p.id || (p as any)._id || "").toString(),
          name: p.name,
          description: p.description,
          quantity: p.quantity,
          quantity_str: p.quantityInput || String(p.quantity),
          quantityType: p.quantityType || "prime",
          price: p.sell_price,
          discount: p.discount || 0,
          discountType: p.discountType || "value",
          unit_of_measurement: p.unit_of_measurement,
          cost_price: Number((p as any).cost_price ?? (p as any).purchase_price ?? 0),
        }))
      };

      if (editOrderId) {
        const oldOrder = await db.orders.get(editOrderId);
        if (oldOrder) {
          orderData.created_at = oldOrder.created_at;
          orderData.status = oldOrder.status;

          // Revert old consumed batches if present
          if (oldOrder.items && Array.isArray(oldOrder.items)) {
            const { restoreOfflineBatchesOnSaleRevert } = await import('@/lib/db/offline-stock-manager');
            for (const oldItem of oldOrder.items) {
              if (oldItem.batch_splits && Array.isArray(oldItem.batch_splits)) {
                await restoreOfflineBatchesOnSaleRevert({ consumedBatches: oldItem.batch_splits });
              }
            }
          }
        }
        await db.orders.put(orderData);
      } else {
        await db.orders.add(orderData);
      }

      // 3. Update stock, FIFO batches & missing UOM locally (optimistic)
      for (const p of selectedProducts) {
        const prodId = (p.id || (p as any)._id || "").toString();
        if (prodId) {
          let productDoc = await db.products.get(prodId);
          if (!productDoc) {
            productDoc = await db.products.where("_id").equals(prodId).first();
          }
          if (productDoc) {
            const actualKey = (productDoc.id || prodId).toString();
            // Update stock if goods
            if (!p.type || p.type === "goods" || p.type === "good") {
              if (p.quantityType === "damaged") {
                const currentQty = parseFloat(productDoc.damaged_quantity?.toString() || "0");
                const newQty = Math.max(0, Math.round((currentQty - (Number(p.quantity) || 0)) * 100000) / 100000);
                await db.products.update(actualKey, { damaged_quantity: newQty });
              } else {
                await adjustOfflineStock(actualKey, -(Number(p.quantity) || 0));

                // Offline FIFO consumption
                const valuationMethod = typeof window !== "undefined"
                  ? (localStorage.getItem("setting_stockValuationMethod") || "average")
                  : "average";
                if (valuationMethod === "fifo") {
                  const { consumeOfflineBatchesOnSale } = await import('@/lib/db/offline-stock-manager');
                  const fallbackCost = Number(productDoc.cost_price || productDoc.purchase_price) || 0;
                  const consumption = await consumeOfflineBatchesOnSale({
                    productId: actualKey,
                    saleQty: Number(p.quantity) || 0,
                    fallbackCostPrice: fallbackCost,
                  });
                  (p as any).batch_splits = consumption.consumed_batches;
                  (p as any).cost_price = consumption.effective_unit_cost;
                  (p as any).total_cogs = consumption.total_cogs;
                  (p as any).unfulfilled_quantity = consumption.remaining_unfulfilled_qty;
                  (p as any).is_oversold = consumption.remaining_unfulfilled_qty > 0;
                } else {
                  const avgCost = Number(productDoc.cost_price ?? productDoc.purchase_price ?? (p as any).cost_price) || 0;
                  const curStock = parseFloat(productDoc.quantity?.toString() || productDoc.in_stock?.toString() || "0");
                  const saleQty = Number(p.quantity) || 0;
                  const isDeficit = (curStock < saleQty) || avgCost <= 0;
                  (p as any).cost_price = avgCost;
                  (p as any).total_cogs = Math.round(saleQty * avgCost * 100) / 100;
                  (p as any).unfulfilled_quantity = isDeficit ? Math.max(0, saleQty - Math.max(0, curStock)) : 0;
                  (p as any).is_oversold = isDeficit;
                }
              }
            }

            // Update product latest selling price locally (optimistic)
            const salePriceNum = Number(p.sell_price ?? (p as any).price);
            if (!isNaN(salePriceNum) && salePriceNum > 0) {
              await db.products.update(actualKey, {
                sell_price: salePriceNum,
                sell_price_str: String(salePriceNum),
                price: salePriceNum,
              });
            }

            // If product originally had no UOM and user selected a UOM, update product permanently
            if (p.unit_of_measurement && (!productDoc.unit_of_measurement || productDoc.unit_of_measurement.trim() === "" || productDoc.unit_of_measurement === "-" || productDoc.unit_of_measurement === "none" || p.hadNoUomOriginally)) {
              await db.products.update(actualKey, { unit_of_measurement: p.unit_of_measurement });
              await SyncEngine.queueOperation(
                "products",
                "PUT",
                `/api/products/${actualKey}`,
                { unit_of_measurement: p.unit_of_measurement },
                actualKey
              );
            }
          }
        }
      }

      // Update local order document with attached batch_splits and COGS
      orderData.items = selectedProducts.map(p => ({
        product_id: (p.id || (p as any)._id || "").toString(),
        name: p.name,
        description: p.description,
        quantity: p.quantity,
        quantity_str: p.quantityInput || String(p.quantity),
        quantityType: p.quantityType || "prime",
        price: p.sell_price,
        discount: p.discount || 0,
        discountType: p.discountType || "value",
        unit_of_measurement: p.unit_of_measurement,
        batch_splits: (p as any).batch_splits,
        cost_price: (p as any).cost_price,
        total_cogs: (p as any).total_cogs,
        unfulfilled_quantity: (p as any).unfulfilled_quantity,
        is_oversold: (p as any).is_oversold,
      }));
      await db.orders.put(orderData);
      (payload as any).items = orderData.items;

      // 4. Update balance locally (optimistic)
      const netAmount = finalTotal - (paymentDetails.noPaymentAtAll ? 0 : paymentDetails.paidAmount);
      if (netAmount !== 0) {
        await updateOfflinePartyBalance((selectedCustomer.id || (selectedCustomer as any)._id || "").toString(), netAmount);
      }

      // 5. Sync to server
      if (editOrderId) {
        await SyncEngine.queueOperation("orders", "PUT", `/api/orders/${editOrderId}`, payload, editOrderId);
      } else {
        await SyncEngine.queueOperation("orders", "POST", "/api/orders", payload, localOrderId);
      }

      setCreatedOrderShareData(shareData);

      // Show preview dialog directly, no intermediate success dialog
      setShowInvoicePreview(true);

      // We will reset the form and navigate when they close the preview
    } catch (error: any) {
      console.error("Error creating order:", error);
      setSaveError(error?.message || "An unexpected error occurred while saving the order.");
      setShowSaveErrorDialog(true);
    } finally {
      setIsCreatingOrder(false);
    }
  };

  return (
    <div className="bg-gray-50 min-h-screen pb-24 md:pb-0">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-3 bg-white p-3 rounded-lg shadow-sm">
        <div className="flex items-center gap-2 w-full md:w-auto min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push(`/${locale}/admin/sales/invoice`)}
            className="shrink-0 h-10 w-10 md:h-8 md:w-8 text-gray-500 hover:text-gray-900"
          >
            <ArrowLeftIcon className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 leading-tight">{editOrderId ? (t("editInvoice") || "Edit Sale Invoice") : (t("title") || "Create Sale Invoice")}</h1>
            <p className="text-xs text-gray-500 hidden sm:block">
              {editOrderId ? (t("editInvoiceDescription") || "Modify the details of this sale invoice") : (t("pageDescription") || "Customer ko Sale Invoice banakar bhejein")}
            </p>
          </div>
        </div>
        <div className="hidden md:flex items-center gap-2 w-auto">
          <Button 
            variant="outline" 
            className="text-xs h-8 px-3"
            onClick={handleClear}
          >
            <span className="text-gray-600">{tCommon("clear") || "Clear"}</span>
          </Button>
          <Button
            variant="outline"
            className="text-xs h-8 px-3 text-primary border-primary hover:bg-primary/5 hover:text-primary"
            onClick={() => setShowInvoicePreview(true)}
          >
            {t("preview") || "Preview"}
          </Button>
          <Button
            onClick={handleSaveOrder}
            disabled={isCreatingOrder}
            className="text-xs h-8 px-3 bg-primary text-white hover:bg-primary/90"
          >
            {isCreatingOrder ? (
              <>
                <Loader2Icon className="h-3 w-3 mr-1 animate-spin" />
                {t("creatingOrder") || tCommon("saving") || "Saving..."}
              </>
            ) : (
              editOrderId ? (t("updateInvoice") || "Update") : (t("saveInvoice") || "Add Sale")
            )}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-3">
        {/* Main Content (Left Column) */}
        <div className="xl:col-span-3 space-y-2">
          {/* Section 1: Customer & Invoice Details */}
          <Card className="shadow-sm border-0 ring-1 ring-gray-200">
            <CardHeader className="p-4 pb-2 border-b border-gray-100 flex flex-row items-center gap-3">
              <div className="bg-primary/10 text-primary w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs">1</div>
              <CardTitle className="text-base sm:text-lg m-0">{t("invoiceDetails") || "Customer & Sale Invoice Details"}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-1">
                <div className="space-y-2 sm:col-span-2 xl:col-span-1">
                  <Label htmlFor="customer" className="text-xs font-semibold text-gray-700">
                    {t("customer")} <span className="text-red-500">*</span>
                  </Label>
                  <div>
                      <PartyDropdown
                        value={selectedCustomer?.id ? String(selectedCustomer.id) : ""}
                        onValueChange={(val, customer) =>
                          handleSelectCustomer(val, customer as Customer | undefined)
                        }
                        placeholder={t("selectCustomer")}
                        className="w-full min-h-10 sm:min-h-8 text-sm sm:text-xs"
                        filterActiveOnly={true}
                        enableSearch={true}
                        searchPlaceholder={t("searchCustomer") || "Search customer..."}
                        autoSelectCash={true}
                      />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="invoice-no" className="text-xs font-semibold text-gray-700">
                    {t("invoiceNo")}
                  </Label>
                  <Input
                    id="invoice-no"
                    type="text"
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    onFocus={(e) => {
                      const target = e.currentTarget;
                      setTimeout(() => target.select(), 0);
                    }}
                    placeholder="INV-001"
                    className="h-10 sm:h-8 text-sm sm:text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sale-date" className="text-xs font-semibold text-gray-700">
                    {t("invoiceDate")} <span className="text-red-500">*</span>
                  </Label>
                  <DatePicker
                    value={selectedDate}
                    onChange={(val) => setSelectedDate(val)}
                    className="h-10 sm:h-8 text-sm sm:text-xs bg-white"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="due-date-section" className="text-xs font-semibold text-gray-700">
                    {t("dueDate")}
                  </Label>
                  <DatePicker
                    value={dueDate}
                    onChange={(val) => setDueDate(val)}
                    disabled={!addDueDate}
                    className="h-10 sm:h-8 text-sm sm:text-xs bg-white"
                  />
                  <div className="flex items-center gap-3 min-h-10 sm:min-h-0">
                    <input
                      type="checkbox"
                      id="add-due-date"
                      checked={addDueDate}
                      onChange={(e) => setAddDueDate(e.target.checked)}
                      className="w-5 h-5 sm:w-4 sm:h-4 rounded border-gray-300 text-primary focus:ring-primary"
                    />
                    <Label
                      htmlFor="add-due-date"
                      className="text-sm sm:text-xs text-gray-600 font-normal cursor-pointer"
                    >
                      {t("addDueDate")}
                    </Label>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Section 2: Items Add Karein */}
          <Card className="shadow-sm border-0 ring-1 ring-gray-200">
            <CardHeader className="p-4 pb-2 border-b border-gray-100 flex flex-row items-center gap-3">
              <div className="bg-primary/10 text-primary w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs">2</div>
              <CardTitle className="text-base sm:text-lg m-0">{t("addItems")}</CardTitle>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-3">
              <ItemSelectTable
                selectedProducts={selectedProducts}
                handleQuantityChange={handleQuantityChange}
                handleQuantityBlur={handleQuantityBlur}
                handleQuantityTypeChange={handleQuantityTypeChange}
                handleSellPriceChange={handleSellPriceChange}
                handleSellPriceBlur={handleSellPriceBlur}
                handleDiscountChange={handleDiscountChange}
                handleDiscountTypeChange={handleDiscountTypeChange}
                handleUomChange={handleUomChange}
                handleRemoveProduct={handleRemoveProduct}
                handleSelectProduct={handleSelectProduct}
                handleRowProductChange={handleRowProductChange}
              />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Section 3: Notes (Optional) */}
          <Card className="shadow-sm border-0 ring-1 ring-gray-200">
            <CardHeader className="p-4 pb-2 border-b border-gray-100 flex flex-row items-center gap-3">
              <div className="bg-primary/10 text-primary w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs">3</div>
              <CardTitle className="text-base sm:text-lg m-0">{t("notesOptional") || "Notes (Optional)"}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-3">
              <textarea
                placeholder={t("notesPlaceholder") || "Koi note likhein..."}
                className="w-full min-h-[88px] sm:min-h-[60px] rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm sm:text-xs focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-y"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
              />
              <p className="text-xs text-gray-500 mt-3">{t("notePrintMessage") || "Yeh note invoice par print hoga"}</p>
            </CardContent>
          </Card>

          {/* Section 4: Total Aur Payment */}
          <Card className="shadow-sm border-0 ring-1 ring-gray-200">
            <CardHeader className="p-4 pb-2 border-b border-gray-100 flex flex-row items-center gap-3">
              <div className="bg-primary/10 text-primary w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs">4</div>
              <CardTitle className="text-base sm:text-lg m-0">{t("totalAurPayment") || "Total Aur Payment"}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-3">
              <div className="space-y-2">
                <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                  <span className="text-sm sm:text-xs text-gray-600 font-medium">{t("subTotal")}</span>
                  <span className="text-sm sm:text-xs font-semibold text-gray-900">Rs. {Math.round(total)}</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-1.5 border-b border-gray-100">
                  <span className="text-sm sm:text-xs text-gray-600 font-medium">{t("discount")}</span>
                  <div className="flex gap-2 w-full sm:w-2/3">
                    <NumericInput
                      placeholder="0"
                      className="flex-1 h-10 sm:h-8 text-sm sm:text-xs"
                      value={overallDiscount || ""}
                      onChange={(e) => handleOverallDiscountInputChange(e.target.value)}
                    />
                    <Select
                      value={overallDiscountType}
                      onValueChange={(val) => handleOverallDiscountTypeChange(val as "value" | "percentage")}
                    >
                      <SelectTrigger className="w-24 h-10 sm:h-8 text-sm sm:text-xs bg-white">
                        <SelectValue placeholder={t("pkr")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="value">PKR</SelectItem>
                        <SelectItem value="percentage">%</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 py-1.5 border-b border-gray-100">
                  <span className="text-sm sm:text-xs text-gray-600 font-medium">{t("shippingCharges") || "Shipping / Charges"}</span>
                  <NumericInput
                    placeholder="0"
                    className="w-full sm:w-2/3 h-10 sm:h-8 text-sm sm:text-xs"
                    value={shippingCharges || ""}
                    onChange={(e) => {
                      const value = parseFloat(e.target.value);
                      setShippingCharges(isNaN(value) ? 0 : Math.abs(value));
                    }}
                  />
                </div>

                <div className="flex justify-between items-center p-3 bg-blue-50/50 rounded-lg border border-blue-100 mt-3">
                  <span className="text-primary font-bold text-sm">{t("totalAmount") || "Total Amount"}</span>
                  <span className="text-primary font-bold text-base">Rs. {Math.floor(finalTotal)}</span>
                </div>

                <div className="space-y-1.5 pt-2">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm sm:text-xs text-gray-600 font-medium">{t("paymentMethod")}</span>
                    <div className="w-full">
                      <InvoicePaymentLines
                        lines={paymentLines}
                        onChange={setPaymentLines}
                        total={finalTotal}
                        isCashSale={isCashSale}
                      />
                    </div>
                  </div>

                  {paymentLines.some((line) => line.method) && (
                    <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                      <span className="text-xs text-gray-600 font-medium">{t("receivedAmount") || "Received Amount"}</span>
                      <span className="text-xs font-semibold text-gray-900">
                        Rs. {receivedAmount}
                      </span>
                    </div>
                  )}

                  {paymentLines.some((line) => line.method) && (
                    <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
                      <span className="text-xs text-gray-600 font-medium">{t("balance") || "Balance"}</span>
                      <span className="text-xs font-semibold text-gray-900">
                        Rs. {Math.max(0, Math.floor(finalTotal) - receivedAmount)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
          </div>
        </div>

        {/* Sidebar (Right Column) */}
        <div className="xl:col-span-1 space-y-2">
          <Card className="shadow-sm border-0 ring-1 ring-gray-200 sticky top-3">
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-base sm:text-lg">{t("invoiceSummary") || "Sale Invoice Summary"}</CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-gray-600">
                  <span>{t("items")}</span>
                  <span className="font-medium text-gray-900">{selectedProducts.length}</span>
                </div>
                <div className="flex justify-between text-xs text-gray-600">
                  <span>{t("totalQuantity") || "Total Quantity"}</span>
                  <span className="font-medium text-gray-900">
                    {selectedProducts.reduce((sum, p) => sum + (p.quantity || 1), 0)}
                  </span>
                </div>
                
                <div className="h-px bg-gray-100 my-4"></div>
                
                <div className="flex justify-between text-xs text-gray-600">
                  <span>{t("subTotal")}</span>
                  <span className="font-medium text-gray-900">Rs. {Math.round(total)}</span>
                </div>
                <div className="flex justify-between text-xs text-gray-600">
                  <span>{t("discount")}</span>
                  <span className="font-medium text-gray-900">Rs. {Math.round(overallDiscountAmount)}</span>
                </div>
                <div className="flex justify-between text-xs text-gray-600">
                  <span>{t("shippingCharges") || "Shipping / Charges"}</span>
                  <span className="font-medium text-gray-900">Rs. {Math.round(shippingChargesNum)}</span>
                </div>
                
                <div className="h-px bg-gray-100 my-4"></div>
                



                <div className="flex justify-between items-center mb-3">
                  <span className="font-bold text-gray-900">{t("totalAmount") || "Total Amount"}</span>
                  <span className="font-bold text-lg text-primary">Rs. {Math.floor(finalTotal)}</span>
                </div>

                {paymentLines.some((line) => line.method) && (
                  <>
                    <div className="flex justify-between text-xs text-gray-600 mb-2">
                      <span>{t("receivedAmount") || "Received Amount"}</span>
                      <span className="font-medium text-gray-900">Rs. {receivedAmount}</span>
                    </div>
                    <div className="flex justify-between text-xs text-primary font-bold ">
                      <span>{t("balance") || "Balance"}</span>
                      <span>Rs. {Math.max(0, Math.floor(finalTotal) - receivedAmount)}</span>
                    </div>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t bg-white/95 backdrop-blur-sm p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="outline"
            className="h-11 text-sm px-2"
            onClick={handleClear}
          >
            <span className="text-gray-600">{tCommon("clear") || "Clear"}</span>
          </Button>
          <Button
            variant="outline"
            className="h-11 text-sm px-2 text-primary border-primary hover:bg-primary/5 hover:text-primary"
            onClick={() => setShowInvoicePreview(true)}
          >
            {t("preview") || "Preview"}
          </Button>
          <Button
            onClick={handleSaveOrder}
            disabled={isCreatingOrder}
            className="h-11 text-sm px-2 bg-primary text-white hover:bg-primary/90 whitespace-nowrap"
          >
            {isCreatingOrder ? (
              <>
                <Loader2Icon className="h-4 w-4 mr-1 animate-spin" />
                {tCommon("saving") || "Saving..."}
              </>
            ) : (
              editOrderId ? (tCommon("update") || "Update") : (t("saveInvoice") || "Add Sale")
            )}
          </Button>
        </div>
      </div>

      {/* Show error in modal dialog */}
      <ErrorDialog
        open={showSaveErrorDialog}
        onOpenChange={setShowSaveErrorDialog}
        title={t("error")}
        message={saveError}
      />

      {/* Overstock Warning Dialog */}
      <ConfirmDialog
        open={showOverstockDialog}
        onOpenChange={(open) => {
          setShowOverstockDialog(open);
          if (!open) setDontShowOverstockAgain(false);
        }}
        title={t("overstockWarningTitle")}
        description={
          <div className="space-y-2">
            <ul className="list-disc list-inside space-y-2 text-foreground">
              {overstockItems.map((item, idx) => (
                <li key={idx}>
                  {item.name}: {item.requested} {t("quantityRequested")},{" "}
                  {item.inStock} {t("inStock")}
                </li>
              ))}
            </ul>
            <p className="pt-1">{t("overstockWarningProceed")}</p>
            <label className="flex items-center gap-2 pt-2 cursor-pointer select-none text-sm text-foreground">
              <input
                type="checkbox"
                checked={dontShowOverstockAgain}
                onChange={(e) => setDontShowOverstockAgain(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-primary cursor-pointer"
              />
              <span>{t("dontShowWarningAgain")}</span>
            </label>
          </div>
        }
        confirmLabel={t("overstockProceed")}
        cancelLabel={t("cancel")}
        onConfirm={handleOverstockConfirm}
        onCancel={handleOverstockCancel}
        variant="warning"
      />

      {createdOrderShareData && (
        <div className="hidden" aria-hidden>
          <InvoicePreview
            ref={invoiceShareRef}
            invoiceNo={createdOrderShareData.invoiceNo}
            customer={{
              name: createdOrderShareData.customerName,
              email: createdOrderShareData.customerEmail,
              phone: createdOrderShareData.phone,
            }}
            saleDate={createdOrderShareData.saleDate}
            dueDate={createdOrderShareData.dueDate}
            products={createdOrderShareData.products}
            subtotal={createdOrderShareData.subtotal}
            charges={createdOrderShareData.charges}
            overallDiscount={createdOrderShareData.overallDiscount}
            shippingCharges={createdOrderShareData.shippingCharges}
            total={createdOrderShareData.total}
            noPaymentAtAll={createdOrderShareData.noPaymentAtAll}
            paidAmount={createdOrderShareData.paidAmount}
            paidDate={createdOrderShareData.paidDate}
            paymentSplits={createdOrderShareData.paymentSplits?.map((split) => {
              const methodDoc = paymentMethods.find(
                (method: any) =>
                  String(method.id || method._id) === String(split.method),
              );
              return {
                ...split,
                methodName:
                  methodDoc?.name ||
                  methodDoc?.bank_name ||
                  methodDoc?.bankName ||
                  split.method,
              };
            })}
            companyName={createdOrderShareData.companyName}
            companyLogo={shareCompanyLogo}
            companyAddress={shareCompanyAddress}
            companyPhone={shareCompanyPhone}
            companyEmail={shareCompanyEmail}
            socialProfiles={shareSocialProfiles}
            customerNotes={createdOrderShareData.customerNotes}
          />
        </div>
      )}

      <InvoicePreviewDialog
        open={showInvoicePreview}
        onOpenChange={(isOpen) => {
          setShowInvoicePreview(isOpen);
          if (!isOpen && createdOrderShareData) {
            setSelectedProducts([]);
            setSelectedCustomer(null);
            setInvoiceNo("");
            setSelectedDate(getTodayDateString());
            setAddDueDate(false);
            setDueDate(getTodayDateString());
            setCharges([]);
            setShowAddCharge(false);
            setPaymentLines([createPaymentLine({ key: "pay_1" })]);
            setCreatedOrderShareData(null);
            router.push(`/${locale}/admin/sales/invoice`);
          }
        }}
        invoiceNo={invoiceNo}
        customer={{
          name: selectedCustomer?.name || "",
          email: selectedCustomer?.email,
          phone: selectedCustomer?.phone,
        }}
        saleDate={selectedDate}
        dueDate={addDueDate ? dueDate : null}
        products={selectedProducts.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          quantity: p.quantity,
          quantity_str: p.quantityInput || String(p.quantity),
          quantityType: p.quantityType,
          sell_price: p.sell_price,
          unit_of_measurement: p.unit_of_measurement,
          discount: p.discount,
          discountType: p.discountType,
        }))}
        subtotal={total}
        charges={displayCharges.map((charge) => ({
          item: charge.item,
          value: charge.value,
        }))}
        overallDiscount={overallDiscountAmount}
        shippingCharges={shippingChargesNum}
        total={finalTotal}
        companyName={session?.user?.company || session?.user?.name || ""}
        customerNotes={customerNotes}
        onWhatsApp={handleSendInvoicePdfOnWhatsApp}
        disableWhatsApp={!getWhatsAppLink()}
        isSendingWhatsApp={isSendingWhatsApp}
        initialPayment={{
          method: paymentSplits[0]?.method || "cash",
          paid_amount: receivedAmount,
          paid_date: toSafeISOString(selectedDate),
          no_payment_at_all: receivedAmount <= 0,
          splits: paymentSplits.length > 1 ? paymentSplits : undefined,
        }}
      />
    </div>
  );
}
