'use client';

import { Suspense } from "react";
import ResetPasswordPage from "../components/auth/ResetPassword/resetPassword";

export default function ResetPassword() {

  return (
    <Suspense fallback={<div style={{ textAlign: 'center', marginTop: 100 }}>Loading...</div>}>
      <ResetPasswordPage />
    </Suspense>
  );
}