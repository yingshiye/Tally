import Link from "next/link";
import { brand } from "@/lib/brand";
import { BrandMark } from "@/components/brand/BrandMark";
import { AuthHorizon } from "@/components/features/auth/AuthHorizon";
import { AuthSwitch } from "@/components/features/auth/AuthSwitch";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-svh flex-col overflow-hidden bg-card text-foreground dark:bg-background">
      <AuthHorizon />
      <header className="relative flex items-center justify-between gap-3 px-4 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-md">
          <span className="flex size-7 items-center justify-center rounded-md bg-foreground text-background">
            <BrandMark className="size-[18px]" />
          </span>
          <span className="text-base font-semibold tracking-tight">
            {brand.productName}
          </span>
        </Link>
        <AuthSwitch />
      </header>
      <main
        className={[
          "relative flex flex-1 justify-center px-4 pb-36 pt-8 sm:px-8 sm:pb-56 sm:pt-14",
          "[&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-xl [&_[data-slot=input]]:bg-muted [&_[data-slot=input]]:px-3.5",
          "[&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-xl [&_[data-slot=button]]:font-semibold",
        ].join(" ")}
      >
        {children}
      </main>
    </div>
  );
}
