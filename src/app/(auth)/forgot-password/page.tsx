import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/features/ForgotPasswordForm";
import { AuthScreen } from "@/components/features/auth/AuthHeading";
import { brand } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Reset password — ${brand.productName}`,
};

export default function ForgotPasswordPage() {
  return (
    <AuthScreen
      title="Forgot your password?"
      subtitle="Enter your email and we’ll send you a reset link."
    >
      <ForgotPasswordForm />
    </AuthScreen>
  );
}
