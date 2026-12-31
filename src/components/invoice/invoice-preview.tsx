
"use client";

import React, { forwardRef, useLayoutEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  calculateDiscountValue,
  calculateLineTotal,
} from "@/lib/invoice/calculations";
import { capitalizeShopName, formatCurrencyString } from "@/lib/utils";
import { formatUomDisplay, getUomShortcut } from "@/lib/uom";
import {
  getFilledSocialNetworks,
  getVisibleSocialProfiles,
  type SocialNetwork,
  type SocialProfiles,
} from "@/lib/invoice/social-profiles";
import {
  getSocialNetworkIconSrc,
  SocialNetworkIcon,
} from "@/components/invoice/social-profile-icons";

function SocialProfileBadge({
  network,
  label,
  iconSize,
  fontSize,
  color,
}: {
  network: SocialNetwork | "whatsapp";
  label: string;
  iconSize: number;
  fontSize: number;
  color: string;
}) {
  const [badgeSrc, setBadgeSrc] = useState("");
  const height = Math.max(iconSize, fontSize + 2);

  useLayoutEffect(() => {
    let cancelled = false;
    const scale = 3;
    const gap = 4;
    const font = `500 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.font = font;
    const textWidth = Math.ceil(ctx.measureText(label).width);
    const width = iconSize + gap + textWidth;
    canvas.width = Math.max(1, Math.ceil(width * scale));
    canvas.height = Math.max(1, Math.ceil(height * scale));

    const draw = (img: HTMLImageElement) => {
      if (cancelled) return;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, (height - iconSize) / 2, iconSize, iconSize);
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textBaseline = "middle";
      ctx.fillText(label, iconSize + gap, height / 2);
      setBadgeSrc(canvas.toDataURL("image/png"));
    };

    const img = new Image();
    img.onload = () => draw(img);
    img.src = getSocialNetworkIconSrc(network, color);
    if (img.complete && img.naturalWidth) draw(img);

    return () => {
      cancelled = true;
    };
  }, [network, label, iconSize, fontSize, color, height]);

  if (!badgeSrc) {
    return (
      <span style={{ whiteSpace: "nowrap", verticalAlign: "middle" }}>
        <SocialNetworkIcon network={network} size={iconSize} color={color} />
        <span style={{ marginLeft: "4px", verticalAlign: "middle" }}>{label}</span>
      </span>
    );
  }

  return (
    <img
      src={badgeSrc}
      alt={label}
      style={{
        height: `${height}px`,
        width: "auto",
        display: "inline-block",
        verticalAlign: "middle",
      }}
    />
  );
}

function InvoiceSocialDetails({
  profiles,
  isThermal,
  isScreen,
}: {
  profiles: SocialProfiles;
  isThermal: boolean;
  isScreen: boolean;
}) {
  const iconSize = isThermal ? 10 : 12;
  const iconColor = isThermal ? "#000000" : "#334155";
  const items = [
    ...(["whatsapp1", "whatsapp2"] as const)
      .filter((key) => Boolean(profiles[key]))
      .map((key) => ({
        key,
        network: "whatsapp" as const,
        label: profiles[key],
        href: "",
      })),
    ...getFilledSocialNetworks(profiles).map((item) => ({
      key: item.network,
      network: item.network as SocialNetwork | "whatsapp",
      label: item.handle,
      href: item.href,
    })),
  ];

  const fontSize = isThermal ? 9 : 11;

  const renderItem = (item: (typeof items)[number]) => {
    const content = (
      <SocialProfileBadge
        network={item.network}
        label={item.label}
        iconSize={iconSize}
        fontSize={fontSize}
        color={iconColor}
      />
    );

    if (isScreen && item.href) {
      return (
        <a
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: "inherit",
            textDecoration: "none",
            display: "inline-block",
            verticalAlign: "middle",
          }}
        >
          {content}
        </a>
      );
    }

    return content;
  };

  if (isThermal) {
    return (
      <div
        style={{
          marginTop: "6px",
          fontSize: `${fontSize}px`,
          color: iconColor,
          textAlign: "center",
        }}
      >
        {items.map((item) => (
          <span
            key={item.key}
            style={{
              display: "inline-block",
              margin: "2px 5px",
              verticalAlign: "middle",
            }}
          >
            {renderItem(item)}
          </span>
        ))}
      </div>
    );
  }

  return (
    <table
      style={{
        margin: "0 auto",
        borderCollapse: "collapse",
        fontSize: `${fontSize}px`,
        color: iconColor,
      }}
    >
      <tbody>
        <tr>
          {items.map((item) => (
            <td
              key={item.key}
              style={{
                padding: "0 8px",
                verticalAlign: "middle",
                whiteSpace: "nowrap",
                textAlign: "center",
              }}
            >
              {renderItem(item)}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

export interface InvoiceProduct {
  id: number | string;
  name: string;
  description?: string;
  quantity: number;
  quantity_str?: string;
  quantityType?: "prime" | "damaged";
  sell_price: number;
  unit_of_measurement?: string;
  discount?: number;
  discountType?: "value" | "percentage";
}

export interface InvoiceCharge {
  item: string;
  value: number;
}

export type PrintFormat = "a4" | "thermal" | "thermal58" | "thermal80" | "letter";

export const isThermalPrintFormat = (
  format?: PrintFormat,
): format is "thermal" | "thermal58" | "thermal80" =>
  format === "thermal" || format === "thermal58" || format === "thermal80";

export interface InvoicePreviewProps {
  invoiceNo: string;
  customer: {
    name: string;
    email?: string;
    phone?: string;
    company_name?: string;
    company_address?: string;
    address?: string;
  };
  saleDate: string;
  dueDate: string | null;
  products: InvoiceProduct[];
  subtotal: number;
  charges: InvoiceCharge[];
  overallDiscount?: number;
  shippingCharges?: number;
  total: number;
  noPaymentAtAll: boolean;
  paidAmount: number;
  paidDate: string | null;
  paymentSplits?: { method?: string; amount: number; methodName?: string }[];
  companyLogo?: string | null;
  signatureImage?: string | null;
  includeSignature?: boolean;
  requestCustomerSignature?: boolean;
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  socialProfiles?: SocialProfiles | null;
  customerNotes?: string;
  printFormat?: PrintFormat;
  isScreen?: boolean;
}

const formatDateLong = (dateStr: string) => {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString("en-US", {
    timeZone: "Asia/Karachi",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

const formatDateShort = (dateStr: string) => {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString("en-US", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "long",
    day: "2-digit",
  });
};

const truncateDescription = (desc?: string, limit = 25) => {
  if (!desc) return "";
  return desc.length > limit ? `${desc.slice(0, limit)}...` : desc;
};

export const InvoicePreview = forwardRef<HTMLDivElement, InvoicePreviewProps>(
  (
    {
      invoiceNo,
      customer,
      saleDate,
      dueDate,
      products,
      subtotal,
      charges,
      overallDiscount = 0,
      shippingCharges = 0,
      total,
      noPaymentAtAll,
      paidAmount,
      paidDate,
      paymentSplits,
      companyLogo,
      signatureImage,
      includeSignature = true,
      requestCustomerSignature = false,
      companyName: rawCompanyName,
      companyAddress,
      companyPhone,
      companyEmail,
      socialProfiles,
      customerNotes = "",
      printFormat = "a4",
      isScreen = false,
    },
    ref,
  ) => {
    const companyName = capitalizeShopName(rawCompanyName);
    const visibleSocialProfiles = getVisibleSocialProfiles(socialProfiles);
    const t = useTranslations("invoice");
    const remainingBalance = Math.max(0, total - paidAmount);
    const isThermal = isThermalPrintFormat(printFormat);
    const isThermal58 = printFormat === "thermal58";

    // ─── Size tokens ────────────────────────────────────────────────────────────
    // All sizing via inline styles so html2canvas / print see identical values.
    const S = isThermal58
      ? {
          outerPad: "4px",
          outerPadNum: 4,
          minHeight: "auto",
          headerFontSize: "13px",
          textFontSize: "10px",
          boldFontSize: "11px",
          labelFontSize: "8px",
          logoH: "32px",
          sigH: "36px",
          sigW: "90px",
          headerGap: "4px",
          sectionGap: "6px",
          cellPad: "4px 2px",
        }
      : isThermal
      ? {
          outerPad: "8px",
          outerPadNum: 8,
          minHeight: "auto",       // Thermal has no fixed page height
          headerFontSize: "16px",
          textFontSize: "12px",
          boldFontSize: "14px",
          labelFontSize: "10px",
          logoH: "44px",
          sigH: "48px",
          sigW: "120px",
          headerGap: "8px",
          sectionGap: "10px",
          cellPad: "6px 4px",
        }
      : {
          outerPad: "24px",
          outerPadNum: 24,
          minHeight: isScreen
            ? "auto"
            : printFormat === "letter"
              ? "257mm"
              : "274mm",      // Keep A4/Letter within the printable area after PDF margins
          headerFontSize: "22px",
          textFontSize: "13px",
          boldFontSize: "16px",
          labelFontSize: "9px",
          logoH: "64px",
          sigH: "64px",
          sigW: "192px",
          headerGap: "16px",
          sectionGap: "24px",
          cellPad: "10px 8px",
        };

    return (
      /*
        OUTER DIV — the ref target that html2pdf / html2canvas captures.
        white background + border so it looks like a paper card.
      */
      <div
        ref={ref}
        className="invoice-preview-container"
        style={{
          background: "#ffffff",
          border: isThermal || !isScreen ? "none" : "1px solid #e9ecefff",
          borderRadius: "6px",
          fontFamily: "'Segoe UI', Arial, sans-serif",
          boxSizing: "border-box",
          width: "100%",
          position: "relative",
          margin: "0 auto",
        }}
      >
        {isThermal && (
          <style>{`
            .invoice-preview-container, .invoice-preview-container * {
              color: #000000 !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .invoice-preview-container * {
              border-color: #000000 !important;
            }
            .invoice-preview-container table td, .invoice-preview-container table th {
              border-color: #000000 !important;
            }
          `}</style>
        )}
        {/*
          INNER FLEX COLUMN
          • minHeight keeps A4/Letter content area tall enough that the spacer
            pushes the footer to the bottom even with very few items.
          • Thermal has no fixed height — it just wraps content naturally.
        */}
        <div
          className="invoice-preview-inner"
          style={{
            minHeight: S.minHeight,
            display: "flex",
            flexDirection: "column",
            padding: S.outerPad,
            boxSizing: "border-box",
          }}
        >

          {/* ══════════════════════════════════════════════════════════════════
              HEADER  (Logo | Company Info | Document Title)
              Uses an HTML <table> so every renderer aligns cells identically.
          ══════════════════════════════════════════════════════════════════ */}
          <div style={{ borderBottom: isThermal ? "1px dashed #000000" : "1px solid #94a3b8", paddingBottom: S.sectionGap, marginBottom: S.sectionGap }}>
            {isThermal ? (
              /* ── THERMAL HEADER: stacked centre ── */
              <div style={{ textAlign: "center" }}>
                {companyLogo && (
                  <img
                    src={companyLogo}
                    alt="Company Logo"
                    className="invoice-company-logo"
                    style={{
                      maxHeight: S.logoH,
                      maxWidth: S.sigW,
                      height: "auto",
                      width: "auto",
                      objectFit: "contain",
                      display: "block",
                      margin: "0 auto 8px",
                    }}
                  />
                )}
                {companyName && (
                  <div style={{ fontWeight: 900, fontSize: S.headerFontSize, color: "#0f172a", textTransform: "uppercase", letterSpacing: "-0.3px" }}>
                    {companyName}
                  </div>
                )}
                {visibleSocialProfiles && (
                  <InvoiceSocialDetails
                    profiles={visibleSocialProfiles}
                    isThermal={isThermal}
                    isScreen={isScreen}
                  />
                )}
                {companyAddress && (
                  <div style={{ fontSize: "10px", color: "#334155", marginTop: "4px", lineHeight: 1.4, whiteSpace: "pre-line" }}>
                    {companyAddress}
                  </div>
                )}
                {(companyPhone || companyEmail) && (
                  <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "12px", marginTop: "4px", fontSize: "10px", color: "#334155" }}>
                    {companyPhone && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
                        <span>&#9742;</span>
                        <span>{companyPhone}</span>
                      </span>
                    )}
                    {companyEmail && (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
                        <span>&#9993;</span>
                        <span style={{ textTransform: "lowercase" }}>{companyEmail}</span>
                      </span>
                    )}
                  </div>
                )}
                <div style={{ fontWeight: 900, fontSize: S.headerFontSize, color: "#0f172a", textTransform: "uppercase", marginTop: "8px", letterSpacing: "-0.3px" }}>
                  {t("invoiceTitle")}
                </div>
              </div>
            ) : (
              /* ── A4 / LETTER HEADER: three-column table ── */
              <table className="invoice-a4-header" style={{ width: "100%", borderCollapse: "collapse" }}>
                <tbody>
                  <tr>
                    {/* Logo — LEFT */}
                    <td style={{ width: "25%", verticalAlign: "top" }}>
                      {companyLogo && (
                        <img
                          src={companyLogo}
                          alt="Company Logo"
                          className="invoice-company-logo"
                          style={{
                            maxHeight: S.logoH,
                            maxWidth: "160px",
                            height: "auto",
                            width: "auto",
                            objectFit: "contain",
                            display: "block",
                          }}
                        />
                      )}
                    </td>

                    {/* Company Info — CENTER */}
                    <td style={{ width: "50%", textAlign: "center", verticalAlign: "top" }}>
                      {companyName && (
                        <div style={{
                          fontWeight: 900,
                          fontSize: S.headerFontSize,
                          color: "#0f172a",
                          textTransform: "uppercase",
                          letterSpacing: "-0.5px",
                          lineHeight: 1.2,
                        }}>
                          {companyName}
                        </div>
                      )}
                      {!visibleSocialProfiles && companyAddress && (
                        <div style={{
                          fontSize: "11px",
                          color: "#334155",
                          marginTop: "4px",
                          lineHeight: 1.5,
                          whiteSpace: "pre-line",
                        }}>
                          {companyAddress}
                        </div>
                      )}
                      {/* Phone / Email — inner table keeps perfect vertical alignment */}
                      {!visibleSocialProfiles && (companyPhone || companyEmail) && (
                        <table style={{ margin: "6px auto 0", borderCollapse: "collapse" }}>
                          <tbody>
                            <tr>
                              {companyPhone && (
                                <td style={{
                                  paddingRight: companyEmail ? "20px" : "0",
                                  fontSize: "11px",
                                  color: "#334155",
                                  verticalAlign: "middle",
                                  whiteSpace: "nowrap",
                                }}>
                                  <span style={{ fontSize: "12px", marginRight: "4px" }}>&#9742;</span>
                                  <span>{companyPhone}</span>
                                </td>
                              )}
                              {companyEmail && (
                                <td style={{
                                  fontSize: "11px",
                                  color: "#334155",
                                  verticalAlign: "middle",
                                  whiteSpace: "nowrap",
                                }}>
                                  <span style={{ fontSize: "12px", marginRight: "4px" }}>&#9993;</span>
                                  <span style={{ textTransform: "lowercase" }}>{companyEmail}</span>
                                </td>
                              )}
                            </tr>
                          </tbody>
                        </table>
                      )}
                    </td>

                    {/* Document Title — RIGHT */}
                    <td className="invoice-title-cell" style={{ width: "25%", textAlign: "right", verticalAlign: "top" }}>
                      <div style={{
                        fontWeight: 900,
                        fontSize: S.headerFontSize,
                        color: "#0f172a",
                        textTransform: "uppercase",
                        letterSpacing: "-0.5px",
                      }}>
                        {t("invoiceTitle")}
                      </div>
                    </td>
                  </tr>
                  {visibleSocialProfiles && (
                    <tr>
                      <td colSpan={3} style={{ textAlign: "center", paddingTop: "6px" }}>
                        <InvoiceSocialDetails
                          profiles={visibleSocialProfiles}
                          isThermal={isThermal}
                          isScreen={isScreen}
                        />
                      </td>
                    </tr>
                  )}
                  {visibleSocialProfiles && (companyAddress || companyPhone || companyEmail) && (
                    <tr>
                      <td />
                      <td style={{ textAlign: "center", verticalAlign: "top" }}>
                        {companyAddress && (
                          <div style={{
                            fontSize: "11px",
                            color: "#334155",
                            marginTop: "4px",
                            lineHeight: 1.5,
                            whiteSpace: "pre-line",
                          }}>
                            {companyAddress}
                          </div>
                        )}
                        {(companyPhone || companyEmail) && (
                          <table style={{ margin: "6px auto 0", borderCollapse: "collapse" }}>
                            <tbody>
                              <tr>
                                {companyPhone && (
                                  <td style={{
                                    paddingRight: companyEmail ? "20px" : "0",
                                    fontSize: "11px",
                                    color: "#334155",
                                    verticalAlign: "middle",
                                    whiteSpace: "nowrap",
                                  }}>
                                    <span style={{ fontSize: "12px", marginRight: "4px" }}>&#9742;</span>
                                    <span>{companyPhone}</span>
                                  </td>
                                )}
                                {companyEmail && (
                                  <td style={{
                                    fontSize: "11px",
                                    color: "#334155",
                                    verticalAlign: "middle",
                                    whiteSpace: "nowrap",
                                  }}>
                                    <span style={{ fontSize: "12px", marginRight: "4px" }}>&#9993;</span>
                                    <span style={{ textTransform: "lowercase" }}>{companyEmail}</span>
                                  </td>
                                )}
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </td>
                      <td />
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              CUSTOMER + INVOICE META
          ══════════════════════════════════════════════════════════════════ */}
          <div style={{ marginBottom: S.sectionGap }}>
            {isThermal ? (
              /* ── THERMAL: stacked ── */
              <div style={{ fontSize: S.textFontSize }}>
                <div style={{ fontSize: S.labelFontSize, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#475569", marginBottom: "4px" }}>
                  {t("customerDetails")}
                </div>
                <div style={{ fontWeight: 700, color: "#0f172a" }}>{customer.name}</div>
                {customer.company_name && <div style={{ color: "#334155" }}>{customer.company_name}</div>}
                {(customer.company_address || customer.address) && (
                  <div style={{ fontSize: "10px", color: "#334155", fontStyle: "italic" }}>{customer.company_address || customer.address}</div>
                )}
                {customer.phone && <div style={{ color: "#334155" }}>{customer.phone}</div>}
                {customer.email && <div style={{ color: "#334155" }}>{customer.email}</div>}

                <div style={{ marginTop: "8px", borderTop: isThermal ? "1px dashed #000000" : "1px solid #94a3b8", paddingTop: "6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ color: "#334155" }}>{t("invoiceNoLabel")}:</span>
                    <span style={{ fontWeight: 700 }}>{invoiceNo}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: "2px" }}>
                    <span style={{ color: "#334155" }}>{t("invoiceDate")}:</span>
                    <span style={{ fontWeight: 700 }}>{formatDateShort(saleDate)}</span>
                  </div>
                  {dueDate && (
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: "2px", color: "#ef4444" }}>
                      <span style={{ fontWeight: 500 }}>{t("dueDate")}:</span>
                      <span style={{ fontWeight: 700 }}>{formatDateShort(dueDate)}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ── A4 / LETTER: two-column table ── */
              <table className="invoice-customer-meta" style={{ width: "100%", borderCollapse: "collapse", fontSize: S.textFontSize }}>
                <tbody>
                  <tr>
                    {/* Customer details */}
                    <td style={{ verticalAlign: "top", width: "50%" }}>
                      <div style={{
                        fontSize: "9px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        color: "#475569",
                        marginBottom: "6px",
                      }}>
                        {t("customerDetails") || "Party Details"}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: "14px", color: "#0f172a" }}>
                        {customer.name}
                      </div>
                      {customer.company_name && (
                        <div style={{ fontSize: "13px", color: "#334155", fontWeight: 500, marginTop: "2px" }}>
                          {customer.company_name}
                        </div>
                      )}
                      {(customer.company_address || customer.address) && (
                        <div style={{ fontSize: "11px", color: "#334155", fontStyle: "italic", marginTop: "2px", lineHeight: 1.4 }}>
                          {customer.company_address || customer.address}
                        </div>
                      )}
                      {customer.phone && (
                        <div style={{ fontSize: "12px", color: "#334155", marginTop: "2px" }}>
                          {customer.phone}
                        </div>
                      )}
                      {customer.email && (
                        <div style={{ fontSize: "12px", color: "#334155", marginTop: "2px" }}>
                          {customer.email}
                        </div>
                      )}
                    </td>

                    {/* Invoice number / dates */}
                    <td style={{ verticalAlign: "top", textAlign: "right" }}>
                      <div style={{
                        fontSize: "9px",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.08em",
                        color: "#475569",
                        marginBottom: "6px",
                      }}>
                        {t("invoiceDetails") || "Sale Invoice Details"}
                      </div>
                      <table style={{ marginLeft: "auto", borderCollapse: "collapse", fontSize: "13px" }}>
                        <tbody>
                          <tr>
                            <td style={{ color: "#334155", paddingRight: "16px", paddingBottom: "4px", whiteSpace: "nowrap" }}>
                              {t("invoiceNoLabel") || "Sale Invoice No:"}
                            </td>
                            <td style={{ fontWeight: 700, color: "#0f172a", paddingBottom: "4px", whiteSpace: "nowrap" }}>
                              {invoiceNo}
                            </td>
                          </tr>
                          <tr>
                            <td style={{ color: "#334155", paddingRight: "16px", paddingBottom: "4px", whiteSpace: "nowrap" }}>
                              {t("invoiceDate") || "Date"}:
                            </td>
                            <td style={{ fontWeight: 700, color: "#0f172a", paddingBottom: "4px", whiteSpace: "nowrap" }}>
                              {formatDateShort(saleDate)}
                            </td>
                          </tr>
                          {dueDate && (
                            <tr>
                              <td style={{ color: "#ef4444", paddingRight: "16px", whiteSpace: "nowrap" }}>
                                {t("dueDate") || "Due Date"}:
                              </td>
                              <td style={{ fontWeight: 700, color: "#ef4444", whiteSpace: "nowrap" }}>
                                {formatDateShort(dueDate)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              ITEMS TABLE
          ══════════════════════════════════════════════════════════════════ */}
          <div style={{ marginBottom: S.sectionGap }}>
            <table className="invoice-items-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: S.textFontSize }}>
              <thead>
                <tr style={{ borderBottom: isThermal ? "1.5px dashed #000000" : "2px solid #94a3b8" }}>
                  <th style={{ textAlign: "left", padding: S.cellPad, fontWeight: 700, color: "#0f172a" }}>
                    {t("item")}
                  </th>
                  {!isThermal && (
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 700, color: "#0f172a" }}>
                      {t("sellPrice")}
                    </th>
                  )}
                  <th style={{ textAlign: "right", padding: S.cellPad, fontWeight: 700, color: "#0f172a" }}>
                    {t("qty")}
                  </th>
                  {!isThermal && (
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 700, color: "#0f172a" }}>
                      {t("uom")}
                    </th>
                  )}
                  {!isThermal && (
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 700, color: "#0f172a" }}>
                      {t("discount")}
                    </th>
                  )}
                  {isThermal && (
                    <th style={{ textAlign: "right", padding: S.cellPad, fontWeight: 700, color: "#0f172a" }}>
                      {t("sellPrice") || "Rate"}
                    </th>
                  )}
                  <th style={{ textAlign: "right", padding: S.cellPad, fontWeight: 700, color: "#0f172a" }}>
                    {t("total")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const discountValue = calculateDiscountValue(product);
                  const lineTotal = calculateLineTotal(product);
                  const uomShortcut = getUomShortcut(product.unit_of_measurement);
                  const qtyDisplay = product.quantity_str || (product as any).quantityInput || product.quantity;

                  return (
                    <tr key={product.id} style={{ borderBottom: isThermal ? "1px dotted #000000" : "1px solid #f1f5f9" }}>
                      {/* Product Name & Description & Thermal Discount */}
                      <td style={{ padding: S.cellPad, verticalAlign: "top", wordBreak: "break-word" }}>
                        <div style={{ fontWeight: 600, color: "#1e293b" }}>{product.name}</div>
                        {product.description && (
                          <div style={{
                            fontSize: "9px",
                            color: "#475569",
                            marginTop: "2px",
                            lineHeight: 1.4,
                            whiteSpace: "pre-line",
                            wordBreak: "break-word",
                            fontStyle: "italic"
                          }}>
                            {product.description}
                          </div>
                        )}
                        {isThermal && discountValue > 0 && (
                          <div style={{
                            fontSize: "10px",
                            color: "#475569",
                            marginTop: "2px",
                            fontStyle: "italic",
                          }}>
                            (Disc: -{formatCurrencyString(discountValue)})
                            {product.discountType === "percentage" && product.discount ? ` (${product.discount}%)` : ""}
                          </div>
                        )}
                      </td>

                      {/* A4 Sell Price */}
                      {!isThermal && (
                        <td style={{ textAlign: "right", padding: "10px 8px", color: "#475569" }}>
                          {formatCurrencyString(product.sell_price)}
                        </td>
                      )}

                      {/* Qty (with UOM shortcut in Thermal) */}
                      <td style={{ textAlign: "right", padding: S.cellPad, color: "#334155", whiteSpace: "nowrap" }}>
                        {product.quantityType === "damaged" && (
                          <span style={{ fontSize: "10px", color: "#475569" }}>(dmg) </span>
                        )}
                        {qtyDisplay}
                        {isThermal && uomShortcut ? ` ${uomShortcut}` : ""}
                      </td>

                      {/* A4 UOM */}
                      {!isThermal && (
                        <td style={{ textAlign: "right", padding: "10px 8px", color: "#475569" }}>
                          {formatUomDisplay(product.unit_of_measurement)}
                        </td>
                      )}

                      {/* A4 Discount */}
                      {!isThermal && (
                        <td style={{ textAlign: "right", padding: "10px 8px", color: "#475569" }}>
                          {discountValue > 0 ? (
                            <div>
                              <span>{formatCurrencyString(discountValue)}</span>
                              {product.discountType === "percentage" && product.discount ? (
                                <span style={{ fontSize: "11px", color: "#64748b", marginLeft: "4px" }}>
                                  ({product.discount}%)
                                </span>
                              ) : null}
                            </div>
                          ) : "-"}
                        </td>
                      )}

                      {/* Thermal Rate (before Total) */}
                      {isThermal && (
                        <td style={{ textAlign: "right", padding: S.cellPad, color: "#334155", whiteSpace: "nowrap" }}>
                          {formatCurrencyString(product.sell_price)}
                        </td>
                      )}

                      {/* Line Total */}
                      <td style={{ textAlign: "right", padding: S.cellPad, fontWeight: 700, color: "#0f172a", whiteSpace: "nowrap" }}>
                        {formatCurrencyString(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              TOTALS
          ══════════════════════════════════════════════════════════════════ */}
          <div className="invoice-totals-container" style={{ borderTop: isThermal ? "1.5px dashed #000000" : "1px solid #94a3b8", paddingTop: "12px", marginBottom: S.sectionGap }}>
            {/* Sub Total */}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: S.textFontSize, marginBottom: "6px" }}>
              <span style={{ color: "#334155" }}>Sub Total:</span>
              <span style={{ color: "#334155" }}>{formatCurrencyString(subtotal)}</span>
            </div>

            {/* Overall Discount */}
            {overallDiscount > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: S.textFontSize, marginBottom: "6px" }}>
                <span style={{ color: "#334155" }}>Overall Discount:</span>
                <span style={{ color: "#ef4444" }}>- {formatCurrencyString(Math.min(overallDiscount, subtotal))}</span>
              </div>
            )}

            {/* Shipping */}
            {shippingCharges > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: S.textFontSize, marginBottom: "6px" }}>
                <span style={{ color: "#334155" }}>{t("shippingCharges")}</span>
                <span style={{ color: "#334155" }}>{formatCurrencyString(shippingCharges)}</span>
              </div>
            )}

            {/* Extra Charges */}
            {charges.map((charge, idx) => (
              <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: S.textFontSize, marginBottom: "6px" }}>
                <span style={{ color: "#334155" }}>{charge.item}:</span>
                <span style={{ color: "#334155" }}>{formatCurrencyString(charge.value)}</span>
              </div>
            ))}

            {/* Grand Total */}
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: S.boldFontSize, borderTop: isThermal ? "1.5px dashed #000000" : "1px solid #94a3b8", paddingTop: "8px", marginTop: "4px" }}>
              <span style={{ color: "#0f172a" }}>{t("total")} :</span>
              <span style={{ color: "#0f172a" }}>{formatCurrencyString(total)}</span>
            </div>

            {/* Payment Info */}
            <div style={{ marginTop: "12px", textAlign: "right", fontSize: S.textFontSize }}>
              {!noPaymentAtAll && paidAmount > 0 && (
                <div style={{ marginBottom: "4px", color: "#334155" }}>
                  <span style={{ fontWeight: 600 }}>{t("paidOn")}</span>{" "}
                  {paidDate ? formatDateLong(paidDate) : "—"} —{" "}
                  {formatCurrencyString(paidAmount)}
                </div>
              )}
              {!noPaymentAtAll && paymentSplits && paymentSplits.length > 1 && (
                <div style={{ marginBottom: "4px", color: "#334155" }}>
                  {paymentSplits.map((split, idx) => (
                    <div key={`${split.method || split.methodName || "pay"}-${idx}`}>
                      {split.methodName || split.method || t("paymentMethod")}:{" "}
                      {formatCurrencyString(split.amount)}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ color: "#334155" }}>
                <span style={{ fontWeight: 600 }}>{t("remainingBalance")}</span>{" "}
                {formatCurrencyString(remainingBalance)}
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════════════
              CUSTOMER NOTES
          ══════════════════════════════════════════════════════════════════ */}
          {customerNotes && (
            <div style={{
              marginBottom: S.sectionGap,
              borderLeft: isThermal ? "2px solid #000000" : "3px solid #94a3b8",
              paddingLeft: "12px",
              paddingTop: "6px",
              paddingBottom: "6px",
              backgroundColor: isThermal ? "transparent" : "#f8fafc",
              borderRadius: "0 6px 6px 0",
              maxWidth: "420px",
            }}>
              <div style={{ fontSize: "9px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#475569", marginBottom: "4px" }}>
                {t("customerNotes") || "Notes & Terms"}:
              </div>
              <div style={{ fontSize: "12px", color: "#334155", fontStyle: "italic", lineHeight: 1.5, whiteSpace: "pre-line" }}>
                {customerNotes}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              SIGNATURES
          ══════════════════════════════════════════════════════════════════ */}
          {((signatureImage && includeSignature) || requestCustomerSignature) && (
            <div style={{ 
              marginTop: isThermal ? "16px" : "24px",
              marginBottom: isThermal ? "16px" : "24px"
            }}>
              {isThermal ? (
                /* ── THERMAL signatures: stacked ── */
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {signatureImage && includeSignature && (
                    <div>
                      <img
                        src={signatureImage}
                        alt="Company Signature"
                        className="invoice-sig-img"
                        style={{ maxHeight: S.sigH, maxWidth: S.sigW, height: "auto", width: "auto", objectFit: "contain", display: "block", marginBottom: "6px" }}
                      />
                      <div style={{ width: S.sigW, borderTop: isThermal ? "1px solid #000000" : "1px solid #94a3b8", marginBottom: "4px" }} />
                      <div style={{ fontSize: "9px", color: "#475569", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>{companyName}</div>
                    </div>
                  )}
                  {requestCustomerSignature && (
                    <div style={{ textAlign: "right" }}>
                      <div style={{
                        width: "100%", height: S.sigH, border: isThermal ? "1.5px dashed #000000" : "2px dashed #94a3b8", borderRadius: "6px",
                        display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "6px",
                      }}>
                        <span style={{ fontSize: "9px", color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>
                          {t("customerSignature")}
                        </span>
                      </div>
                      <div style={{ width: S.sigW, borderTop: isThermal ? "1px solid #000000" : "1px solid #94a3b8", marginBottom: "4px", marginLeft: "auto" }} />
                      <div style={{ fontSize: "9px", color: "#475569", textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}>{customer.name}</div>
                    </div>
                  )}
                </div>
              ) : (
                /* ── A4 / LETTER signatures: side by side ── */
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <tbody>
                    <tr>
                      {signatureImage && includeSignature ? (
                        <td style={{ verticalAlign: "bottom", width: "50%" }}>
                          <img
                            src={signatureImage}
                            alt="Company Signature"
                            className="invoice-sig-img"
                            style={{ maxHeight: S.sigH, maxWidth: "160px", height: "auto", width: "auto", objectFit: "contain", display: "block", marginBottom: "6px" }}
                          />
                          <div style={{ width: "160px", borderTop: "1px solid #94a3b8", marginBottom: "4px" }} />
                          <div style={{ fontSize: "9px", color: "#475569", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700 }}>{companyName}</div>
                        </td>
                      ) : (
                        <td style={{ width: "50%" }} />
                      )}
                      {requestCustomerSignature && (
                        <td style={{ verticalAlign: "bottom", textAlign: "right" }}>
                          <div style={{ display: "inline-block" }}>
                            <div className="invoice-sig-box" style={{
                              width: S.sigW, height: S.sigH,
                              border: "2px dashed #94a3b8", borderRadius: "8px",
                              display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "6px",
                            }}>
                              <span style={{ fontSize: "9px", color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700 }}>
                                {t("customerSignature")}
                              </span>
                            </div>
                            <div className="invoice-sig-line" style={{ width: "160px", borderTop: "1px solid #94a3b8", marginBottom: "4px", marginLeft: "auto" }} />
                            <div style={{ fontSize: "9px", color: "#475569", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 700, textAlign: "right" }}>
                              {customer.name}
                            </div>
                          </div>
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              SPACER — pushes footer to bottom on short-content pages.
              On multi-page docs this collapses and footer sits after content.
          ══════════════════════════════════════════════════════════════════ */}
          {!isScreen && <div style={{ flex: 1 }} />}

          {/* ══════════════════════════════════════════════════════════════════
              FOOTER / DISCLAIMER
              Normal-flow (not fixed/absolute) so:
              • 1-page  → flex spacer pushes it to bottom of page
              • Multi-page → appears naturally after last content block
          ══════════════════════════════════════════════════════════════════ */}
          <div style={{ borderTop: isThermal ? "1px dashed #000000" : "1px solid #f1f5f9", marginTop: isThermal ? "16px" : "32px", paddingTop: "10px", textAlign: "center" }}>
            <p style={{
              fontSize: isThermal58 ? "7px" : "8px",
              color: isThermal ? "#000000" : "#94a3b8",
              opacity: 0.55,
              fontStyle: "italic",
              margin: 0,
            }}>
              {t("computerGeneratedDisclaimer") || "This is a computer generated document from DukaanKhata.app 03212575665"}
            </p>
          </div>

        </div>{/* end inner flex column */}
      </div>
    );
  },
);

InvoicePreview.displayName = "InvoicePreview";