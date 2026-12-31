export type InvoiceWhatsAppItem = {
  name: string;
  quantity: string;
  amount: string;
};

export type InvoiceWhatsAppCharge = {
  label: string;
  amount: string;
};

export type InvoiceWhatsAppMessageInput = {
  greeting: string;
  invoiceTitle: string;
  invoiceNoLabel: string;
  invoiceNo: string;
  dateLabel: string;
  saleDate: string;
  customerLabel: string;
  customerName: string;
  itemsLabel: string;
  items: InvoiceWhatsAppItem[];
  subtotalLabel: string;
  subtotal: string;
  discountLabel?: string;
  discount?: string;
  shippingLabel?: string;
  shipping?: string;
  charges?: InvoiceWhatsAppCharge[];
  totalLabel: string;
  total: string;
  paidLabel?: string;
  paid?: string;
  balanceLabel?: string;
  balance?: string;
  notes?: string;
  thanks: string;
  shopName?: string;
};

function stripTrailingColon(label: string) {
  return label.replace(/[:：]\s*$/, "").trim();
}

export function formatWhatsAppMoney(currency: string, amount: number) {
  const symbol = (currency || "Rs.").trim();
  return `${symbol} ${Math.floor(amount || 0)}`;
}

export function buildInvoiceWhatsAppMessage(input: InvoiceWhatsAppMessageInput) {
  const lines: string[] = [];

  if (input.greeting.trim()) {
    lines.push(input.greeting.trim(), "");
  }

  lines.push(`*${input.invoiceTitle.trim()}*`);
  if (input.invoiceNo) {
    lines.push(`${stripTrailingColon(input.invoiceNoLabel)}: ${input.invoiceNo}`);
  }
  if (input.saleDate) {
    lines.push(`${stripTrailingColon(input.dateLabel)}: ${input.saleDate}`);
  }
  if (input.customerName) {
    lines.push(`${stripTrailingColon(input.customerLabel)}: ${input.customerName}`);
  }

  if (input.items.length > 0) {
    lines.push("", `*${stripTrailingColon(input.itemsLabel)}*`);
    input.items.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.name}`);
      lines.push(`   ${item.quantity}  |  ${item.amount}`);
    });
  }

  lines.push("");
  lines.push(`${stripTrailingColon(input.subtotalLabel)}: ${input.subtotal}`);

  if (input.discount && input.discountLabel) {
    lines.push(`${stripTrailingColon(input.discountLabel)}: ${input.discount}`);
  }
  if (input.shipping && input.shippingLabel) {
    lines.push(`${stripTrailingColon(input.shippingLabel)}: ${input.shipping}`);
  }
  input.charges?.forEach((charge) => {
    if (!charge.label) return;
    lines.push(`${charge.label}: ${charge.amount}`);
  });

  lines.push(`*${stripTrailingColon(input.totalLabel)}: ${input.total}*`);

  if (input.paid && input.paidLabel) {
    lines.push(`${stripTrailingColon(input.paidLabel)}: ${input.paid}`);
  }
  if (input.balance && input.balanceLabel) {
    lines.push(`${stripTrailingColon(input.balanceLabel)}: ${input.balance}`);
  }

  if (input.notes?.trim()) {
    lines.push("", input.notes.trim());
  }

  lines.push("");
  if (input.thanks.trim()) {
    lines.push(input.thanks.trim());
  }
  if (input.shopName?.trim()) {
    lines.push(`*${input.shopName.trim()}*`);
  }

  return lines.join("\n").trim();
}
