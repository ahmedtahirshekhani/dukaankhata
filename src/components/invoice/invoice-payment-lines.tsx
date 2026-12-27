"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { NumericInput } from "@/components/ui/numeric-input";
import { PaymentMethodDropdown } from "@/components/dropdown/payment-method-dropdown";

export interface InvoicePaymentLine {
  key: string;
  method: string;
  amount: number | "";
}

interface InvoicePaymentLinesProps {
  lines: InvoicePaymentLine[];
  onChange: (lines: InvoicePaymentLine[]) => void;
  total: number;
  isCashSale?: boolean;
  clampToTotal?: boolean;
}

export function createPaymentLine(
  partial?: Partial<InvoicePaymentLine>,
): InvoicePaymentLine {
  return {
    key:
      partial?.key ||
      `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    method: partial?.method || "",
    amount: partial?.amount ?? "",
  };
}

export function InvoicePaymentLines({
  lines,
  onChange,
  total,
  isCashSale = false,
  clampToTotal = true,
}: InvoicePaymentLinesProps) {
  const t = useTranslations("invoice");
  const maxTotal = Math.floor(total);
  const isSplit = lines.length > 1;

  const receivedTotal = lines.reduce((sum, line) => {
    const amount = line.amount === "" ? 0 : Number(line.amount) || 0;
    return sum + amount;
  }, 0);

  const updateLine = (key: string, patch: Partial<InvoicePaymentLine>) => {
    onChange(
      lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const addLine = () => {
    if (!clampToTotal) {
      onChange([...lines, createPaymentLine()]);
      return;
    }
    const firstLineAmount =
      isCashSale && !isSplit && (lines[0]?.amount === "" || lines[0]?.amount == null)
        ? maxTotal
        : receivedTotal;
    const remaining = Math.max(0, maxTotal - firstLineAmount);
    const nextLines =
      isCashSale && !isSplit && (lines[0]?.amount === "" || lines[0]?.amount == null)
        ? [{ ...lines[0], amount: maxTotal }]
        : lines;
    onChange([
      ...nextLines,
      createPaymentLine({ amount: remaining > 0 ? remaining : "" }),
    ]);
  };

  const removeLine = (key: string) => {
    if (lines.length <= 1) return;
    onChange(lines.filter((line) => line.key !== key));
  };

  return (
    <div className="space-y-2">
      {lines.map((line, index) => (
        <div key={line.key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <PaymentMethodDropdown
              value={line.method}
              onValueChange={(value) => updateLine(line.key, { method: value })}
              placeholder="Cash in Hand"
              defaultToCash={index === 0}
            />
          </div>

          <NumericInput
            value={
              line.amount === ""
                ? isCashSale && !isSplit && maxTotal > 0
                  ? maxTotal
                  : ""
                : line.amount
            }
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === "") {
                updateLine(line.key, { amount: "" });
                return;
              }
              const nextAmount = Number(raw);
              const otherTotal = lines.reduce((sum, other) => {
                if (other.key === line.key) return sum;
                return (
                  sum + (other.amount === "" ? 0 : Number(other.amount) || 0)
                );
              }, 0);
              const clamped = Number.isNaN(nextAmount)
                ? 0
                : clampToTotal
                  ? Math.max(
                      0,
                      Math.min(nextAmount, Math.max(0, maxTotal - otherTotal)),
                    )
                  : Math.max(0, nextAmount);
              updateLine(line.key, { amount: clamped });
            }}
            placeholder="0"
            className="w-20 sm:w-24 h-10 sm:h-8 text-sm sm:text-xs font-semibold shrink-0"
          />

          {isSplit && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-10 w-10 sm:h-8 sm:w-8 shrink-0 text-gray-500"
              onClick={() => removeLine(line.key)}
              aria-label={t("removePaymentMethod")}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      ))}

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-10 sm:h-8 px-2 text-sm sm:text-xs text-primary"
        onClick={addLine}
      >
        <Plus className="h-3.5 w-3.5 mr-1" />
        {t("addAnotherPaymentMethod")}
      </Button>
    </div>
  );
}
