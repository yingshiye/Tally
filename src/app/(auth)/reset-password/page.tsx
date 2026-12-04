import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/features/ResetPasswordForm";
import { AuthScreen } from "@/components/features/auth/AuthHeading";
import { brand } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Set new password — ${brand.productName}`,
};

export default function ResetPasswordPage() {
  return (
    <AuthScreen
      title="Set a new password"
    >
      <ResetPasswordForm />
    </AuthScreen>
  );
}
