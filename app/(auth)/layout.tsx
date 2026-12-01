import { ReactNode } from "react";
import Image from "next/image";

// No redirect here: /join/<slug> is used both by new people and by signed-in
// people joining another institution. Sign-in and sign-up redirect themselves.
const Layout = ({ children }: { children: ReactNode }) => (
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

export default Layout;
