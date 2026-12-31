import { Suspense } from "react";
import { connection } from "next/server";
import { socialSignUpEnabled } from "@/lib/auth/sign-in-settings";
import RegisterForm from "./register-form";

export default async function RegisterPage() {
  // Rendered per request, so the setting is read when the page is asked for
  // and not fixed at build time.
  await connection();
  return (
    <Suspense>
      <RegisterForm socialSignUp={socialSignUpEnabled()} />
    </Suspense>
  );
}
