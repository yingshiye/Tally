import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/features/LoginForm";
import { brand } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Log in — ${brand.productName}`,
};

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
