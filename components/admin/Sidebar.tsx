"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn, getInitials } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

interface Props {
  /** Server-rendered institution switcher (renders nothing for single-institution people). */
  switcher?: React.ReactNode;
  links: { img: string; route: string; text: string }[];
  institutionName: string;
  user: { name: string; email: string };
}

const Sidebar = ({ switcher, links, institutionName, user }: Props) => {
  const pathname = usePathname();

  return (
    <aside className="admin-sidebar print:hidden" aria-label="Admin">
      <div className="scroll">
        <div className="logo">
          <Image src="/icons/admin/logo.svg" alt="" height={37} width={37} />
          <h1 className="line-clamp-2 text-lg">{institutionName}</h1>
        </div>

        {switcher && <div className="mt-6 max-md:hidden">{switcher}</div>}

        <nav aria-label="Admin sections" className="mt-6 flex flex-col gap-1.5">
          {links.map((link) => {
            const selected = link.route === "/admin" ? pathname === "/admin" : pathname.startsWith(link.route);
            return (
              <Link
                href={link.route}
                key={link.route}
                aria-current={selected ? "page" : undefined}
                className={cn("link focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-admin", selected && "bg-primary-admin shadow-sm")}
              >
                <div className="relative size-5">
                  <Image src={link.img} alt="" fill className={cn("object-contain", selected && "brightness-0 invert")} />
                </div>
                <p className={selected ? "text-white" : "text-dark-400"}>{link.text}</p>
              </Link>
            );
          })}
        </nav>

        <Link href="/" className="mt-6 block rounded-lg px-5 py-3 text-sm font-medium text-primary-admin hover:underline max-md:hidden">
          ← Back to library
        </Link>
      </div>

      <div className="user">
        <Avatar>
          <AvatarFallback className="bg-amber-100">{getInitials(user.name || "IN")}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col max-md:hidden">
          <p className="truncate font-semibold text-dark-200">{user.name}</p>
          <p className="truncate text-xs text-light-500">{user.email}</p>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
