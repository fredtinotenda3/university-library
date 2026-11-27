import { cn } from "@/lib/utils";

/** Accessible table primitives for the admin area (light theme). */
export function Table({
  caption,
  className,
  children,
}: {
  caption: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="w-full overflow-x-auto" tabIndex={0} role="region" aria-label={caption}>
      <table className={cn("w-full min-w-[640px] border-collapse text-left text-sm", className)}>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export const Th = ({ children, className }: { children?: React.ReactNode; className?: string }) => (
  <th scope="col" className={cn("bg-light-300 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-dark-200 first:rounded-l-lg last:rounded-r-lg", className)}>
    {children}
  </th>
);

export const Td = ({ children, className }: { children?: React.ReactNode; className?: string }) => (
  <td className={cn("border-b border-light-400 px-4 py-3 align-middle text-dark-400", className)}>{children}</td>
);

export const EmptyRow = ({ cols, message }: { cols: number; message: string }) => (
  <tr>
    <td colSpan={cols} className="px-4 py-12 text-center text-light-500">
      {message}
    </td>
  </tr>
);
