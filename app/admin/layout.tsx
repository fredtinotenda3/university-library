import { ReactNode } from "react";
import "@/styles/admin.css";
import Sidebar from "@/components/admin/Sidebar";
import { requirePagePermission } from "@/platform/auth/context";

const Layout = async ({ children }: { children: ReactNode }) => {
  // Authorisation is checked here against the database, not just in middleware.
  const ctx = await requirePagePermission("admin:access", "/");

  return (
    <main className="flex min-h-screen w-full flex-row">
      <Sidebar institutionName={ctx.institutionName} user={{ name: ctx.fullName, email: ctx.email }} />
      <div id="main-content" tabIndex={-1} className="admin-container outline-none">{children}</div>
    </main>
  );
};
export default Layout;
