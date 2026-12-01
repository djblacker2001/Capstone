'use client';

import { Suspense } from "react";
import Verify from "../components/auth/Verify/verify";

export default function VerifyPage() {
  return (
    <Suspense fallback={
        <div style={{ textAlign: 'center', marginTop: '100px', fontFamily: 'Arial' }}>
          <h2>Đang tải...</h2>
        </div>
      }
    >
      <Verify/>
    </Suspense>
  );
}