export const adminSections = {
  users: { title: "Users", group: "Workspace", anchor: "users" },
  messages: {
    title: "Contact inbox",
    group: "Operations",
    anchor: "contact-messages",
  },
  reports: {
    title: "User feedback",
    group: "Operations",
    anchor: "user-feedback",
  },
  pulse: {
    title: "Customer pulse",
    group: "Operations",
    anchor: "customer-pulse",
  },
  feedback: {
    title: "Render feedback",
    group: "Operations",
    anchor: "render-feedback",
  },
  payments: {
    title: "Payment reviews",
    group: "Operations",
    anchor: "payment-reviews",
  },
  compute: {
    title: "Compute accounts",
    group: "System",
    anchor: "compute-accounts",
  },
  settings: {
    title: "Service settings",
    group: "System",
    anchor: "private-settings",
  },
} as const;

export type AdminSection = keyof typeof adminSections;
export const sectionIds = Object.keys(adminSections) as AdminSection[];

export function isAdminSection(value: string): value is AdminSection {
  return Object.hasOwn(adminSections, value);
}

export function adminDestination(hash: string) {
  const section = sectionIds.find(
    (id) => "#" + adminSections[id].anchor === hash,
  );
  return section ? "/admin/" + section : "/admin";
}

export function isAdminUserId(value: string | null): value is string {
  return (
    value?.length === 36 &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function operatorReturnPath(path: string, userId: string | null) {
  return path === "/admin/users" && isAdminUserId(userId)
    ? path + "?user=" + userId
    : path;
}

export function signInDestination(value: string | null) {
  if (value === "/admin" || value === "/studio/admin") return "/admin";
  const userDetail = "/admin/users?user=";
  if (
    value?.startsWith(userDetail) &&
    isAdminUserId(value.slice(userDetail.length))
  )
    return value;
  if (value?.startsWith("/admin/") && isAdminSection(value.slice(7)))
    return value;
  return "/studio";
}
