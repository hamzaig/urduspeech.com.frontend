"use client";

import dynamic from "next/dynamic";
import { adminSections, type AdminSection } from "@/lib/admin-navigation";
import { useOperatorSession } from "./operator-shell";

const UserDirectory = dynamic(() =>
  import("./sections/user-directory").then((m) => m.UserDirectory),
);
const ContactInbox = dynamic(() =>
  import("./sections/contact-inbox").then((m) => m.ContactInbox),
);
const AdminRenderFeedback = dynamic(() =>
  import("../admin-render-feedback").then((m) => m.AdminRenderFeedback),
);
const PaymentReviews = dynamic(() =>
  import("./sections/payment-reviews").then((m) => m.PaymentReviews),
);
const ModalAccounts = dynamic(() =>
  import("./sections/modal-accounts").then((m) => m.ModalAccounts),
);
const ServiceSettings = dynamic(() =>
  import("./sections/service-settings").then((m) => m.ServiceSettings),
);

export function AdminSectionView({ section }: { section: AdminSection }) {
  const { fresh } = useOperatorSession();
  const panels = {
    users: <UserDirectory fresh={fresh} />,
    messages: <ContactInbox />,
    feedback: <AdminRenderFeedback />,
    payments: <PaymentReviews fresh={fresh} />,
    compute: <ModalAccounts fresh={fresh} />,
    settings: <ServiceSettings fresh={fresh} />,
  };
  return (
    <div className="ops-section-view">
      <div className="ops-page-title">
        <h1>{adminSections[section].title}</h1>
      </div>
      {panels[section]}
    </div>
  );
}
