import { notFound } from "next/navigation";
import { adminSections, isAdminSection } from "@/lib/admin-navigation";
import { AdminSectionView } from "@/components/admin/section-view";

type Props = { params: Promise<{ section: string }> };

export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return {
    title: isAdminSection(section)
      ? adminSections[section].title
      : "Page not found",
  };
}

export default async function AdminSectionPage({ params }: Props) {
  const { section } = await params;
  if (!isAdminSection(section)) notFound();
  return <AdminSectionView section={section} />;
}
