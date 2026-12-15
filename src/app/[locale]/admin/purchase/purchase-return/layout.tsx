import { requireServerPermission } from "@/lib/auth/rbac";

export default async function PurchaseReturnLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode;
  params: { locale: string };
}) {
  await requireServerPermission("purchase.view_purchase_return", locale, "/admin/purchase");
  return <>{children}</>;
}
