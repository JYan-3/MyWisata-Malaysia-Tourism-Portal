"use client";

import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CUSTOMER_ROW_CLASS } from "@/components/customer/customer-page-shell";
import { Breadcrumbs } from "@/components/shared/breadcrumbs";
import { getCustomerBreadcrumbModel } from "@/lib/customer/breadcrumbs";

export function CustomerBreadcrumbs() {
  const pathname = usePathname();
  const { t } = useTranslation("customer");
  const model = getCustomerBreadcrumbModel(pathname);
  if (model.mode !== "automatic") return null;
  return <div className={`${CUSTOMER_ROW_CLASS} print:hidden`}>
    <Breadcrumbs label={t("ui.place.breadcrumb")} items={model.items.map((item) => ({ ...item, label: t(item.labelKey) }))} />
  </div>;
}
