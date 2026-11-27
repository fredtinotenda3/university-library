import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    institutionId?: string;
  }
  interface Session {
    user: {
      id: string;
      institutionId: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    institutionId?: string;
  }
}
