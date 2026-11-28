import { ReactNode } from "react";
import Image from "next/image";
import { getAuthContext } from "@/platform/auth/context";
import { redirect } from "next/navigation";

const Layout = async ({ children }: { children: ReactNode }) => {
  // Only leave the sign-in pages when the session is VALID against the database
  // (same check as the member area). A bare cookie is not enough: a stale one,
  // for example from before tenancy, would otherwise bounce between /sign-in and /.
  const ctx = await getAuthContext();

  if (ctx) redirect("/");

  return (
    <main className="auth-container">
      <section className="auth-form">
        <div className="auth-box">
          <div className="flex flex-row gap-3">
            <Image src="/icons/logo.svg" alt="logo" width={37} height={37} />
            <h1 className="text-2xl font-semibold text-white">BookWise</h1>
          </div>

          <div>{children}</div>
        </div>
      </section>

      <section className="auth-illustration">
        <Image
          src="/images/auth-illustration.png"
          alt="auth illustration"
          height={1000}
          width={1000}
          className="size-full object-cover"
        />
      </section>
    </main>
  );
};

export default Layout;
